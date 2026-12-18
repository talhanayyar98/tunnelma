"""What training produces: the settings, the fitted model and the cross-validation scores."""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from app.features import Mode

DEFAULT_SEED = 20_261_218


@dataclass(frozen=True)
class Settings:
    model_id: str
    mode: Mode
    data: str
    synthetic: bool
    seed: int = DEFAULT_SEED
    folds: int = 5
    # Regularisation strength (scikit-learn's alpha, 1/C): larger is simpler.
    alpha: float = 1.0


@dataclass(frozen=True)
class Fitted:
    """A fitted model, in the form model.json stores and the service applies."""

    features: tuple[str, ...]
    log1p: tuple[str, ...]
    mean: np.ndarray
    std: np.ndarray
    coefficients: np.ndarray
    intercept: float

    def scaled(self, x: np.ndarray) -> np.ndarray:
        mask = np.array([name in self.log1p for name in self.features])
        logged = np.where(mask, np.log1p(np.clip(x, 0, None)), x)
        return (logged - self.mean) / self.std

    def probability(self, x: np.ndarray) -> np.ndarray:
        """Probability of struggling per row, rounded as the service rounds it."""
        logit = self.scaled(x) @ self.coefficients + self.intercept
        return np.round(1 / (1 + np.exp(-logit)), 4)


@dataclass(frozen=True)
class Scores:
    macro_f1: float
    accuracy: float
    balanced_accuracy: float
    auc: float | None  # None when the predictions are constant or one label is missing


@dataclass(frozen=True)
class Fold:
    rows: int
    participants: int
    model: Scores
    majority: Scores
    last_answer: Scores | None


@dataclass
class CrossValidation:
    folds: list[Fold] = field(default_factory=list)
    # Out-of-fold probability for every row, and the confusion matrix of those predictions.
    probability: np.ndarray = field(default_factory=lambda: np.array([]))
    confusion: np.ndarray = field(default_factory=lambda: np.zeros((2, 2), dtype=np.int64))
