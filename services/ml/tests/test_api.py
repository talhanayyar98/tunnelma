import json

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from tests.helpers import COURSE_FEATURES, write_model

LAB_FEATURES = ["failedRuns5m", "faceShare", "mouseTravel"]
VALUES = {"failedRuns5m": 4, "minutesSinceRun": 3, "lastPassShare": 0.25}


@pytest.fixture
def client(models_dir, rules):
    # Failed runs and time since the last run raise the estimate; passing tests lower it.
    write_model(models_dir, "course-test", coefficients=[1.0, 0.5, -2.0])
    write_model(models_dir, "lab-test", features=LAB_FEATURES, synthetic=False)
    with TestClient(create_app(models_dir, rules)) as client:
        yield client


def post_estimate(client, model="course-test", mode="course", features=None):
    body = {"model": model, "mode": mode, "features": VALUES if features is None else features}
    return client.post("/v1/estimate", json=body)


def error_of(response):
    return response.json()["error"]


def test_health_lists_the_models(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "models": ["course-test", "lab-test"]}


def test_the_service_starts_without_models(models_dir, rules):
    with TestClient(create_app(models_dir, rules)) as client:
        assert client.get("/health").json() == {"status": "ok", "models": []}
        assert client.get("/v1/models").json() == {"models": []}


def test_lists_each_model_with_its_features_labels_data_version_and_card(client):
    models = client.get("/v1/models").json()["models"]
    assert [model["id"] for model in models] == ["course-test", "lab-test"]
    course = models[0]
    assert course["mode"] == "course"
    assert course["kind"] == "logistic_regression"
    assert course["features"] == COURSE_FEATURES
    assert course["labels"] == ["not_struggling", "struggling"]
    assert course["synthetic"] is True
    assert course["data"] == "Hand-written for the tests."
    assert course["trainedAt"] == "2026-12-18T12:00:00Z"
    assert len(course["sha256"]) == 64
    assert course["version"] == course["sha256"][:12]
    assert course["card"].startswith("# Test model")
    assert models[1]["synthetic"] is False


def test_estimates_the_state_with_the_model_and_its_version(client):
    response = post_estimate(client)
    assert response.status_code == 200
    body = response.json()
    version = client.get("/v1/models").json()["models"][0]["version"]
    assert body["model"] == {"id": "course-test", "version": version, "synthetic": True}
    assert body["state"] in ("struggling", "not_struggling")
    assert 0 <= body["probability"] <= 1
    assert body["state"] == ("struggling" if body["probability"] >= 0.5 else "not_struggling")


def test_more_failed_runs_raise_the_estimate(client):
    calm = post_estimate(client, features={**VALUES, "failedRuns5m": 0, "lastPassShare": 1})
    stuck = post_estimate(client, features={**VALUES, "failedRuns5m": 12, "lastPassShare": 0})
    assert calm.json()["state"] == "not_struggling"
    assert stuck.json()["state"] == "struggling"
    assert stuck.json()["probability"] > calm.json()["probability"]


def test_a_lab_study_may_use_a_course_or_a_lab_model(client):
    assert post_estimate(client, mode="lab").status_code == 200
    lab = {"failedRuns5m": 2, "faceShare": 0.9, "mouseTravel": 1200}
    response = post_estimate(client, model="lab-test", mode="lab", features=lab)
    assert response.status_code == 200
    assert response.json()["model"]["synthetic"] is False


def test_refuses_a_lab_model_for_a_course_study(client):
    lab = {"failedRuns5m": 2, "faceShare": 0.9, "mouseTravel": 1200}
    response = post_estimate(client, model="lab-test", mode="course", features=lab)
    assert response.status_code == 400
    assert error_of(response)["code"] == "model_not_allowed"


# The guard (plan §3): a course model is never asked about typing timing or the mouse.
@pytest.mark.parametrize("mode", ["course", "lab"])
@pytest.mark.parametrize("feature", ["keyIntervalMean", "mouseTravel", "typingSpeed", "gazeX"])
def test_refuses_a_course_estimate_with_a_keystroke_mouse_or_face_feature(client, mode, feature):
    response = post_estimate(client, mode=mode, features={**VALUES, feature: 1.0})
    assert response.status_code == 400
    error = error_of(response)
    assert error["code"] == "biometric_not_allowed"
    assert error["details"] == {"features": [feature]}


def test_refuses_missing_and_extra_features(client):
    features = {"failedRuns5m": 1, "lastPassShare": 0.5, "runs5m": 3}
    response = post_estimate(client, features=features)
    assert response.status_code == 400
    error = error_of(response)
    assert error["code"] == "invalid_features"
    assert error["details"] == {"missing": ["minutesSinceRun"], "extra": ["runs5m"]}


@pytest.mark.parametrize("value", ["NaN", "Infinity", "-Infinity"])
def test_refuses_a_non_finite_feature(client, value):
    body = json.dumps({"model": "course-test", "mode": "course", "features": VALUES})
    body = body.replace('"lastPassShare": 0.25', f'"lastPassShare": {value}')
    response = client.post(
        "/v1/estimate", content=body, headers={"content-type": "application/json"}
    )
    assert response.status_code == 400
    error = error_of(response)
    assert error["code"] == "invalid_features"
    assert error["details"] == {"nonFinite": ["lastPassShare"]}


def test_an_unknown_model_is_not_found(client):
    response = post_estimate(client, model="course-v9")
    assert response.status_code == 404
    assert error_of(response)["code"] == "not_found"


@pytest.mark.parametrize(
    "body",
    [
        {"model": "course-test", "features": VALUES},
        {"model": "course-test", "mode": "exam", "features": VALUES},
        {"model": "Course test", "mode": "course", "features": VALUES},
        {"model": "course-test", "mode": "course", "features": {**VALUES, "runs5m": "3"}},
        {"model": "course-test", "mode": "course", "features": {**VALUES, "runs5m": True}},
        {"model": "course-test", "mode": "course", "features": VALUES, "participantId": "P1"},
    ],
)
def test_refuses_a_malformed_request(client, body):
    response = client.post("/v1/estimate", json=body)
    assert response.status_code == 400
    assert error_of(response)["code"] == "invalid_request"


def test_unknown_routes_and_methods_use_the_error_shape(client):
    assert client.get("/v1/nothing").json() == {
        "error": {"code": "not_found", "message": "No such route."}
    }
    response = client.get("/v1/estimate")
    assert response.status_code == 405
    assert error_of(response)["code"] == "method_not_allowed"


def test_a_broken_model_stops_the_app_from_starting(models_dir, rules):
    write_model(models_dir, "course-bad", features=[*COURSE_FEATURES, "mouseTravel"])
    with pytest.raises(ValueError, match="mouseTravel"):
        create_app(models_dir, rules)
