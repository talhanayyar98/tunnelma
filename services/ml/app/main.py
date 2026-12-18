"""The HTTP API: health, the models and their cards, and one estimate per request.

The service keeps no state and reads no database: the API computes named features and asks for
an estimate (docs/plans/phase-4.md, decision 4). It runs inside the Docker network, where only
the API can reach it. Start it with `uvicorn --factory app.main:create_app`.

Errors use the API's shape, {"error": {"code", "message", "details"?}}.
"""

from __future__ import annotations

import logging
import math
from datetime import datetime
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from starlette.exceptions import HTTPException

from app.features import FeatureRules, Mode, load_rules
from app.models import LABELS, MODEL_ID_PATTERN, MODELS_DIR, Model, State, load_models

logger = logging.getLogger("uvicorn.error")


class ServiceError(Exception):
    def __init__(self, status: int, code: str, message: str, details: object = None) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details


def error_response(status: int, code: str, message: str, details: object = None) -> JSONResponse:
    error: dict[str, object] = {"code": code, "message": message}
    if details is not None:
        error["details"] = jsonable_encoder(details)
    return JSONResponse({"error": error}, status_code=status)


class Health(BaseModel):
    status: Literal["ok"]
    models: list[str]


class ModelInfo(BaseModel):
    id: str
    mode: Mode
    kind: str
    version: str = Field(description="First 12 hex digits of model.json's SHA-256.")
    sha256: str
    synthetic: bool
    data: str
    trainedAt: datetime
    features: list[str]
    labels: list[str]
    card: str = Field(description="The model card, MODEL_CARD.md.")


class ModelList(BaseModel):
    models: list[ModelInfo]


class EstimateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    model: str = Field(pattern=MODEL_ID_PATTERN, max_length=60)
    mode: Mode = Field(description="The study's mode: a course study may use only course models.")
    features: dict[str, float] = Field(
        max_length=200, description="Exactly the model's features, by name."
    )


class ModelRef(BaseModel):
    id: str
    version: str
    synthetic: bool


class Estimate(BaseModel):
    model: ModelRef
    state: State
    probability: float = Field(ge=0, le=1, description="Probability of struggling.")


def info(model: Model) -> ModelInfo:
    return ModelInfo(
        id=model.id,
        mode=model.mode,
        kind=model.file.kind,
        version=model.version,
        sha256=model.sha256,
        synthetic=model.file.synthetic,
        data=model.file.data,
        trainedAt=model.file.trained_at,
        features=list(model.features),
        labels=list(LABELS),
        card=model.card,
    )


def check_request(request: EstimateRequest, model: Model, rules: FeatureRules) -> None:
    """Refuses a lab model for a course study, a keystroke, mouse or face feature for a course
    model, and any missing, extra or non-finite feature."""
    if request.mode == "course" and model.mode != "course":
        raise ServiceError(
            400,
            "model_not_allowed",
            "A course study can only use a course model, which reads no biometric signals.",
        )
    if model.mode == "course":
        biometric = rules.biometric_names(request.features)
        if biometric:
            raise ServiceError(
                400,
                "biometric_not_allowed",
                "Course models never read keystroke timing, the mouse or the face.",
                {"features": biometric},
            )
    names = set(request.features)
    missing = [name for name in model.features if name not in names]
    extra = sorted(names - set(model.features))
    non_finite = sorted(
        name for name, value in request.features.items() if not math.isfinite(value)
    )
    if missing or extra or non_finite:
        details = {"missing": missing, "extra": extra, "nonFinite": non_finite}
        raise ServiceError(
            400,
            "invalid_features",
            f"Send exactly the features of {model.id}, each a finite number.",
            {key: value for key, value in details.items() if value},
        )


def create_app(models_dir: Path = MODELS_DIR, rules: FeatureRules | None = None) -> FastAPI:
    """The app, with every model loaded and checked; any broken model stops it here."""
    rules = rules or load_rules()
    models = load_models(models_dir, rules)
    for model in models.values():
        data = "synthetic" if model.file.synthetic else "real"
        logger.info("Loaded model %s (version %s, %s data)", model.id, model.version, data)

    # No /docs page: it loads its scripts from a CDN, and only the API calls this service.
    app = FastAPI(title="Tunnelma ML service", version="1", docs_url=None, redoc_url=None)

    @app.exception_handler(ServiceError)
    async def service_error(_request: Request, error: ServiceError) -> JSONResponse:
        return error_response(error.status, error.code, error.message, error.details)

    @app.exception_handler(RequestValidationError)
    async def invalid_request(_request: Request, error: RequestValidationError) -> JSONResponse:
        return error_response(400, "invalid_request", "The request is not valid.", error.errors())

    @app.exception_handler(HTTPException)
    async def http_error(_request: Request, error: HTTPException) -> JSONResponse:
        if error.status_code == 404:
            return error_response(404, "not_found", "No such route.")
        if error.status_code == 405:
            return error_response(405, "method_not_allowed", "This route takes another method.")
        return error_response(error.status_code, "bad_request", "The request could not be read.")

    # Starlette re-raises the error after this response, so uvicorn still logs it.
    @app.exception_handler(Exception)
    async def internal(_request: Request, _error: Exception) -> JSONResponse:
        return error_response(500, "internal", "Something went wrong in the ML service.")

    @app.get("/health")
    def health() -> Health:
        return Health(status="ok", models=list(models))

    @app.get("/v1/models")
    def list_models() -> ModelList:
        return ModelList(models=[info(model) for model in models.values()])

    @app.post("/v1/estimate")
    def estimate(request: EstimateRequest) -> Estimate:
        model = models.get(request.model)
        if model is None:
            raise ServiceError(404, "not_found", f"No model {request.model}.")
        check_request(request, model, rules)
        state, probability = model.estimate(request.features)
        return Estimate(
            model=ModelRef(id=model.id, version=model.version, synthetic=model.file.synthetic),
            state=state,
            probability=probability,
        )

    return app
