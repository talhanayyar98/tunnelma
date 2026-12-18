from fastapi.testclient import TestClient

from app.main import create_app
from app.models import MODELS_DIR, load_models


def test_the_service_starts_with_the_shipped_models():
    with TestClient(create_app()) as client:
        assert client.get("/health").status_code == 200


def test_shipped_course_models_read_only_course_features(rules):
    for model in load_models(MODELS_DIR, rules).values():
        if model.mode == "course":
            assert set(model.features) <= rules.allowed("course"), model.id
            assert rules.biometric_names(model.features) == [], model.id
