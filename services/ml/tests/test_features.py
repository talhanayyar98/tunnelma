import json
from pathlib import Path

import pytest

from app.features import FEATURES_FILE, FeatureRulesError, load_rules


def test_the_course_allowlist_has_no_biometric_feature(rules):
    assert rules.course
    assert rules.biometric_names(rules.course) == []


def test_lab_models_add_signal_features_to_the_course_ones(rules):
    signals = [name for name in rules.lab if name not in rules.course]
    assert signals
    assert rules.biometric_names(signals) == signals


@pytest.mark.parametrize(
    "name",
    ["keyIntervalMean", "typingSpeed", "keystrokesPerMin", "mouseTravel", "pointerIdle", "gazeX"],
)
def test_the_pattern_catches_keystroke_mouse_and_face_names(rules, name):
    assert rules.biometric_names([name]) == [name]


def write_rules(tmp_path: Path, **changes: object) -> Path:
    data = json.loads(FEATURES_FILE.read_text())
    data.update(changes)
    path = tmp_path / "features.json"
    path.write_text(json.dumps(data))
    return path


def test_a_hand_edited_course_list_with_typing_timing_stops_the_service(tmp_path, rules):
    course = [*rules.course, "keyIntervalMean"]
    path = write_rules(tmp_path, course=course, lab=[*rules.lab, "keyIntervalMean"])
    with pytest.raises(FeatureRulesError, match="keyIntervalMean"):
        load_rules(path)


def test_a_course_feature_missing_from_the_lab_list_stops_the_service(tmp_path, rules):
    path = write_rules(tmp_path, lab=list(rules.lab[1:]))
    with pytest.raises(FeatureRulesError, match="also be a lab feature"):
        load_rules(path)


@pytest.mark.parametrize(
    "changes",
    [{"course": []}, {"course": "runs5m"}, {"lab": ["runs5m", "runs5m"]}, {"biometricPattern": ""}],
)
def test_a_broken_allowlist_file_stops_the_service(tmp_path, changes):
    with pytest.raises(FeatureRulesError):
        load_rules(write_rules(tmp_path, **changes))
