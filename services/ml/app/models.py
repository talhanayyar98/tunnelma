"""The models the service runs, loaded from models/<id>/ (format: models/README.md).

Each model is one JSON file with its weights, its scaler and the names of its features, plus a
model card. They are only ever loaded together, so a model can never see unscaled features or
features in the wrong order. Any model that fails a check stops the service at startup instead
of giving wrong estimates; a course model with a feature outside the course allowlist is one.
"""

from __future__ import annotations

import hashlib
import math
from collections.abc import Mapping
from datetime import datetime
from pathlib import Path
from typing import Literal

import numpy as np
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.features import FeatureRules, Mode

MODELS_DIR = Path(__file__).resolve().parent.parent / "models"
MODEL_FILE = "model.json"
CARD_FILE = "MODEL_CARD.md"

# Model ids start with the mode they are for; the same rule as ModelId in packages/shared.
MODEL_ID_PATTERN = r"^(course|lab)-[a-z0-9]+(-[a-z0-9]+)*$"

# The model gives the probability of the second label; at or above this it is the state.
State = Literal["not_struggling", "struggling"]
LABELS: tuple[State, State] = ("not_struggling", "struggling")
THRESHOLD = 0.5


class ModelError(ValueError):
    """A model file failed a check: the service must not start."""


class ModelFile(BaseModel):
    """model.json, as training writes it."""

    model_config = ConfigDict(extra="forbid", strict=True, frozen=True, allow_inf_nan=False)

    format: Literal[1]
    id: str = Field(pattern=MODEL_ID_PATTERN, max_length=60)
    mode: Literal["course", "lab"]
    kind: Literal["logistic_regression"]
    synthetic: bool
    data: str = Field(min_length=1, max_length=500)
    trained_at: datetime = Field(alias="trainedAt")
    features: tuple[str, ...] = Field(min_length=1)
    log1p: tuple[str, ...]
    mean: tuple[float, ...]
    std: tuple[float, ...]
    coefficients: tuple[float, ...]
    intercept: float
    labels: tuple[Literal["not_struggling"], Literal["struggling"]]


class Model:
    """A loaded model: logistic regression on log1p-transformed, standardised features."""

    def __init__(self, file: ModelFile, sha256: str, card: str) -> None:
        self.file = file
        self.sha256 = sha256
        self.card = card
        self._log1p = np.array([name in file.log1p for name in file.features])
        self._mean = np.array(file.mean, dtype=np.float64)
        self._std = np.array(file.std, dtype=np.float64)
        self._coefficients = np.array(file.coefficients, dtype=np.float64)

    @property
    def id(self) -> str:
        return self.file.id

    @property
    def mode(self) -> Mode:
        return self.file.mode

    @property
    def features(self) -> tuple[str, ...]:
        return self.file.features

    @property
    def version(self) -> str:
        """The first 12 hex digits of model.json's SHA-256: it changes whenever the model does."""
        return self.sha256[:12]

    def probability(self, values: Mapping[str, float]) -> float:
        """The probability of struggling, for values of exactly this model's features."""
        x = np.array([values[name] for name in self.features], dtype=np.float64)
        x = np.where(self._log1p, np.log1p(np.clip(x, 0, None)), x)
        logit = float(((x - self._mean) / self._std) @ self._coefficients + self.file.intercept)
        # The logistic function, written so that neither branch can overflow.
        if logit >= 0:
            return 1 / (1 + math.exp(-logit))
        odds = math.exp(logit)
        return odds / (1 + odds)

    def estimate(self, values: Mapping[str, float]) -> tuple[State, float]:
        """The state and its probability (rounded to 4 places, which the state follows)."""
        probability = round(self.probability(values), 4)
        return (LABELS[1] if probability >= THRESHOLD else LABELS[0]), probability


def _check(file: ModelFile, folder: Path, rules: FeatureRules) -> None:
    where = f"{folder.name}/{MODEL_FILE}"
    if file.id != folder.name:
        raise ModelError(f"{where}: id {file.id} differs from its folder's name")
    if not file.id.startswith(f"{file.mode}-"):
        raise ModelError(f"{where}: a {file.mode} model's id must start with {file.mode}-")
    if len(set(file.features)) != len(file.features):
        raise ModelError(f"{where}: features name a feature twice")
    outside = [name for name in file.features if name not in rules.allowed(file.mode)]
    if outside:
        raise ModelError(
            f"{where}: {file.mode} models may only read the {file.mode} features in "
            f"packages/shared/src/ml.ts, not {', '.join(outside)}"
        )
    if file.mode == "course":
        biometric = rules.biometric_names(file.features)
        if biometric:
            raise ModelError(
                f"{where}: course models never read keystroke timing, the mouse or the face: "
                f"{', '.join(biometric)}"
            )
    if not set(file.log1p) <= set(file.features) or len(set(file.log1p)) != len(file.log1p):
        raise ModelError(f"{where}: log1p must name some of the model's features, each once")
    for key in ("mean", "std", "coefficients"):
        if len(getattr(file, key)) != len(file.features):
            raise ModelError(f"{where}: {key} needs one value per feature")
    if any(value <= 0 for value in file.std):
        raise ModelError(f"{where}: every std must be above 0")


def load_model(folder: Path, rules: FeatureRules) -> Model:
    """Loads and checks one model folder; raises ModelError on any problem."""
    path, card_path = folder / MODEL_FILE, folder / CARD_FILE
    if not path.is_file():
        raise ModelError(f"{folder.name}: {MODEL_FILE} is missing")
    if not card_path.is_file() or not card_path.read_text(encoding="utf-8").strip():
        raise ModelError(f"{folder.name}: every model needs a {CARD_FILE}")
    raw = path.read_bytes()
    try:
        file = ModelFile.model_validate_json(raw)
    except ValidationError as error:
        raise ModelError(f"{folder.name}/{MODEL_FILE}: {error}") from error
    _check(file, folder, rules)
    return Model(file, hashlib.sha256(raw).hexdigest(), card_path.read_text(encoding="utf-8"))


def load_models(folder: Path, rules: FeatureRules) -> dict[str, Model]:
    """Every model in the folder, one per sub-folder, by id."""
    if not folder.is_dir():
        raise ModelError(f"No models folder at {folder}")
    models = [
        load_model(child, rules)
        for child in sorted(folder.iterdir())
        if child.is_dir() and not child.name.startswith((".", "_"))
    ]
    return {model.id: model for model in models}
