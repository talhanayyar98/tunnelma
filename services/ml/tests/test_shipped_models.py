import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.models import MODELS_DIR, load_models
from training.results import DEFAULT_SEED, Settings
from training.train import train

TRAINING_DATA = Path(__file__).resolve().parent.parent / "training" / "data"


def test_the_service_starts_with_the_shipped_models():
    with TestClient(create_app()) as client:
        assert client.get("/health").status_code == 200


def test_shipped_course_models_read_only_course_features(rules):
    for model in load_models(MODELS_DIR, rules).values():
        if model.mode == "course":
            assert set(model.features) <= rules.allowed("course"), model.id
            assert rules.biometric_names(model.features) == [], model.id


@pytest.mark.parametrize("model_id", ["course-v1", "lab-v1"])
def test_a_shipped_model_is_rebuilt_exactly_from_its_table(model_id, tmp_path):
    shipped = json.loads((MODELS_DIR / model_id / "model.json").read_text(encoding="utf-8"))
    settings = Settings(
        model_id=model_id,
        mode=shipped["mode"],
        data=shipped["data"],
        synthetic=shipped["synthetic"],
        seed=DEFAULT_SEED,
    )
    folder = train(TRAINING_DATA / f"{model_id}.csv", settings, tmp_path)
    rebuilt = json.loads((folder / "model.json").read_text(encoding="utf-8"))
    for key in ("features", "log1p", "labels"):
        assert rebuilt[key] == shipped[key], key
    # The solver's last digits can differ between machines; an estimate's 4 places do not.
    for key, tolerance in (("mean", 1e-9), ("std", 1e-9), ("coefficients", 1e-4)):
        assert rebuilt[key] == pytest.approx(shipped[key], abs=tolerance), key
    assert rebuilt["intercept"] == pytest.approx(shipped["intercept"], abs=1e-4)
