import hashlib
import math

import pytest

from app.models import ModelError, load_model, load_models
from tests.helpers import COURSE_FEATURES, write_model


def expected_probability(values, mean=0.5, std=2.0, coefficient=1.0, intercept=-0.25):
    """The model's sum written out by hand, for the conftest model."""
    logs = {"failedRuns5m", "minutesSinceRun"}
    total = intercept
    for name in COURSE_FEATURES:
        x = math.log1p(max(values[name], 0)) if name in logs else values[name]
        total += coefficient * (x - mean) / std
    return 1 / (1 + math.exp(-total))


def test_loads_a_course_model_with_its_card_and_version(models_dir, rules):
    folder = write_model(models_dir)
    model = load_model(folder, rules)
    assert model.id == "course-test"
    assert model.mode == "course"
    assert model.features == tuple(COURSE_FEATURES)
    assert model.card.startswith("# Test model")
    assert model.sha256 == hashlib.sha256((folder / "model.json").read_bytes()).hexdigest()
    assert model.version == model.sha256[:12]


@pytest.mark.parametrize(
    "values",
    [
        {"failedRuns5m": 0, "minutesSinceRun": 0, "lastPassShare": 1},
        {"failedRuns5m": 4, "minutesSinceRun": 3, "lastPassShare": 0.25},
        {"failedRuns5m": 30, "minutesSinceRun": 10, "lastPassShare": 0},
        # log1p counts a negative value as 0.
        {"failedRuns5m": -3, "minutesSinceRun": 0, "lastPassShare": 1},
    ],
)
def test_the_probability_is_logistic_regression_on_scaled_log1p_features(models_dir, rules, values):
    model = load_model(write_model(models_dir), rules)
    assert model.probability(values) == pytest.approx(expected_probability(values), abs=1e-12)


def test_the_state_follows_the_rounded_probability(models_dir, rules):
    model = load_model(write_model(models_dir, intercept=0.0, coefficients=[0.0, 0.0, 0.0]), rules)
    assert model.estimate({name: 1 for name in COURSE_FEATURES}) == ("struggling", 0.5)
    low = load_model(write_model(models_dir, "course-low", intercept=-40.0), rules)
    state, probability = low.estimate({name: 1 for name in COURSE_FEATURES})
    assert (state, probability) == ("not_struggling", 0.0)
    high = load_model(write_model(models_dir, "course-high", intercept=800.0), rules)
    assert high.estimate({name: 1 for name in COURSE_FEATURES}) == ("struggling", 1.0)


def test_loads_every_folder_and_skips_files_and_hidden_folders(models_dir, rules):
    write_model(models_dir, "course-a")
    write_model(models_dir, "lab-b", features=["failedRuns5m", "mouseTravel", "faceShare"])
    (models_dir / "README.md").write_text("# Models\n")
    (models_dir / ".cache").mkdir()
    assert list(load_models(models_dir, rules)) == ["course-a", "lab-b"]


def test_an_empty_folder_has_no_models(models_dir, rules):
    assert load_models(models_dir, rules) == {}


def test_a_missing_folder_stops_the_service(tmp_path, rules):
    with pytest.raises(ModelError, match="No models folder"):
        load_models(tmp_path / "nowhere", rules)


# The guard (plan §3): a course model can never read keystroke timing, the mouse or the face.
@pytest.mark.parametrize("feature", ["keyIntervalMean", "mouseTravel", "faceShare", "gazeSpread"])
def test_refuses_a_course_model_with_a_biometric_feature(models_dir, rules, feature):
    folder = write_model(models_dir, features=[*COURSE_FEATURES, feature])
    with pytest.raises(ModelError, match=f"course models may only read .*{feature}"):
        load_model(folder, rules)
    with pytest.raises(ModelError):
        load_models(models_dir, rules)


def test_refuses_a_course_model_with_any_feature_outside_the_allowlist(models_dir, rules):
    folder = write_model(models_dir, features=[*COURSE_FEATURES, "linesOfCode"])
    with pytest.raises(ModelError, match="linesOfCode"):
        load_model(folder, rules)


def test_a_lab_model_may_read_signals_but_nothing_outside_the_lab_allowlist(models_dir, rules):
    signals = ["failedRuns5m", "mouseTravel", "faceShare"]
    assert load_model(write_model(models_dir, "lab-ok", features=signals), rules).mode == "lab"
    folder = write_model(models_dir, "lab-bad", features=[*signals, "keyIntervalMean"])
    with pytest.raises(ModelError, match="keyIntervalMean"):
        load_model(folder, rules)


@pytest.mark.parametrize(
    ("model_id", "overrides", "message"),
    [
        ("course-test", {"id": "course-other"}, "differs from its folder"),
        ("course-test", {"mode": "lab"}, "must start with lab-"),
        ("course-test", {"features": ["runs5m", "runs5m"]}, "twice"),
        ("course-test", {"log1p": ["runs5m"]}, "log1p"),
        ("course-test", {"mean": [0.0, 0.0]}, "mean needs one value per feature"),
        ("course-test", {"coefficients": [1.0]}, "coefficients needs one value per feature"),
        ("course-test", {"std": [1.0, 0.0, 1.0]}, "above 0"),
        ("course-test", {"labels": ["struggling", "not_struggling"]}, "labels"),
        ("course-test", {"kind": "lstm"}, "kind"),
        ("course-test", {"format": 2}, "format"),
        ("course-test", {"synthetic": "yes"}, "synthetic"),
        ("course-test", {"trainedAt": "yesterday"}, "trainedAt"),
        ("course-test", {"intercept": "0.1"}, "intercept"),
        ("course-test", {"extra": 1}, "extra"),
        ("course-test", {"features": []}, "features"),
        ("Course-Test", {}, "id"),
    ],
)
def test_refuses_a_broken_model_file(models_dir, rules, model_id, overrides, message):
    folder = write_model(models_dir, model_id, **overrides)
    with pytest.raises(ModelError, match=message):
        load_model(folder, rules)


def test_refuses_non_finite_weights(models_dir, rules):
    folder = write_model(models_dir)
    path = folder / "model.json"
    path.write_text(path.read_text().replace('"intercept": -0.25', '"intercept": NaN'))
    with pytest.raises(ModelError, match="intercept"):
        load_model(folder, rules)


@pytest.mark.parametrize("card", [None, "  \n"])
def test_refuses_a_model_without_a_card(models_dir, rules, card):
    folder = write_model(models_dir, card=card)
    with pytest.raises(ModelError, match=r"MODEL_CARD\.md"):
        load_model(folder, rules)


def test_refuses_a_folder_without_a_model_file(models_dir, rules):
    (models_dir / "course-empty").mkdir()
    with pytest.raises(ModelError, match=r"model\.json is missing"):
        load_models(models_dir, rules)
