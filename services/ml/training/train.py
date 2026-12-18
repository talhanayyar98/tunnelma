"""Trains a model folder from a training table and writes the evidence for its card.

    pnpm ml:train <dataset.csv> --model course-v2 --mode course --data "<what it is>" [--synthetic]

1. The table is checked: in course mode only course features (training/dataset.py).
2. Cross-validation: 5 folds split by participant, so no participant is in both the training and
   the test part of a fold, stratified by label and seeded. Each fold is scored against two
   baselines: always the training part's most common label, and the last check-in answer
   (struggling if it was confused or frustrated).
3. The model is fitted on every row and written as models/<id>/model.json, with the training
   report (report.html) and, if the folder has none yet, a model card to complete.

The same table and seed give the same model. Paths are read from where pnpm was run.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections.abc import Sequence
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import sklearn
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    balanced_accuracy_score,
    confusion_matrix,
    f1_score,
    roc_auc_score,
)
from sklearn.model_selection import StratifiedGroupKFold

from app.features import load_rules
from app.models import CARD_FILE, LABELS, MODEL_FILE, MODELS_DIR, THRESHOLD, load_model
from training.card import render_card
from training.dataset import Dataset, DatasetError, load_dataset
from training.report import render_report
from training.results import (
    DEFAULT_SEED,
    CrossValidation,
    Fitted,
    Fold,
    Scores,
    Settings,
)

# Heavy-tailed counts get log1p before scaling; shares and check-in columns do not.
LOG1P_FEATURES = frozenset(
    {
        "minutesOnTask",
        "runs5m",
        "failedRuns5m",
        "errorRuns5m",
        "failedRunsInARow",
        "minutesSinceRun",
        "idleMinutesAfterFail",
        "editMinutes5m",
        "hiddenMinutes5m",
        "hintsOnTask",
        # Lab signals: rates and amounts, not shares.
        "blinksPerMin",
        "headMovement",
        "mouseTravel",
        "mouseSpeed",
        "mouseClicks",
    }
)


def fit(x: np.ndarray, y: np.ndarray, features: Sequence[str], settings: Settings) -> Fitted:
    log1p = tuple(name for name in features if name in LOG1P_FEATURES)
    mask = np.array([name in log1p for name in features])
    logged = np.where(mask, np.log1p(np.clip(x, 0, None)), x)
    mean = logged.mean(axis=0)
    std = logged.std(axis=0)
    std[std < 1e-9] = 1.0  # a constant feature stays at 0 instead of dividing by ~0
    model = LogisticRegression(
        alpha=settings.alpha, class_weight="balanced", max_iter=1_000, random_state=settings.seed
    )
    model.fit((logged - mean) / std, y)
    return Fitted(
        features=tuple(features),
        log1p=log1p,
        mean=mean,
        std=std,
        coefficients=model.coef_[0].astype(np.float64),
        intercept=float(model.intercept_[0]),
    )


def score(y: np.ndarray, probability: np.ndarray) -> Scores:
    predicted = (probability >= THRESHOLD).astype(np.int64)
    varied = len(np.unique(y)) == 2 and len(np.unique(probability)) > 1
    return Scores(
        macro_f1=float(f1_score(y, predicted, average="macro", labels=[0, 1], zero_division=0)),
        accuracy=float(accuracy_score(y, predicted)),
        balanced_accuracy=float(balanced_accuracy_score(y, predicted)),
        auc=float(roc_auc_score(y, probability)) if varied else None,
    )


def last_answer_baseline(dataset: Dataset) -> np.ndarray | None:
    """Struggling if the last check-in answer was confused or frustrated; None without either."""
    columns = [
        dataset.features.index(name)
        for name in ("checkinConfused", "checkinFrustrated")
        if name in dataset.features
    ]
    if not columns:
        return None
    return (dataset.x[:, columns] > 0).any(axis=1).astype(np.float64)


def cross_validate(dataset: Dataset, settings: Settings) -> CrossValidation:
    if len(np.unique(dataset.participants)) < settings.folds:
        raise DatasetError(f"Cross-validation needs at least {settings.folds} participants.")
    splitter = StratifiedGroupKFold(
        n_splits=settings.folds, shuffle=True, random_state=settings.seed
    )
    last = last_answer_baseline(dataset)
    result = CrossValidation(probability=np.zeros(len(dataset.y)))
    for train, test in splitter.split(dataset.x, dataset.y, dataset.participants):
        fitted = fit(dataset.x[train], dataset.y[train], dataset.features, settings)
        probability = fitted.probability(dataset.x[test])
        result.probability[test] = probability
        common = float(np.bincount(dataset.y[train], minlength=2).argmax())
        result.folds.append(
            Fold(
                rows=len(test),
                participants=len(np.unique(dataset.participants[test])),
                model=score(dataset.y[test], probability),
                majority=score(dataset.y[test], np.full(len(test), common)),
                last_answer=score(dataset.y[test], last[test]) if last is not None else None,
            )
        )
    predicted = (result.probability >= THRESHOLD).astype(np.int64)
    result.confusion = confusion_matrix(dataset.y, predicted, labels=[0, 1])
    return result


def model_file(dataset: Dataset, fitted: Fitted, settings: Settings, trained_at: datetime) -> str:
    data = {
        "format": 1,
        "id": settings.model_id,
        "mode": settings.mode,
        "kind": "logistic_regression",
        "synthetic": settings.synthetic,
        "data": settings.data,
        "trainedAt": trained_at.isoformat().replace("+00:00", "Z"),
        "features": list(dataset.features),
        "log1p": list(fitted.log1p),
        "mean": [float(v) for v in fitted.mean],
        "std": [float(v) for v in fitted.std],
        "coefficients": [float(v) for v in fitted.coefficients],
        "intercept": fitted.intercept,
        "labels": list(LABELS),
    }
    return json.dumps(data, indent=2) + "\n"


def train(
    dataset_path: Path,
    settings: Settings,
    models_dir: Path = MODELS_DIR,
    *,
    force: bool = False,
    trained_at: datetime | None = None,
) -> Path:
    """Trains, writes the model folder and checks that the service loads it. Returns the folder."""
    rules = load_rules()
    dataset = load_dataset(dataset_path, settings.mode, rules)
    folder = models_dir / settings.model_id
    if (folder / MODEL_FILE).exists() and not force:
        raise FileExistsError(f"{folder} already has a model; pass --force to replace it.")
    cv = cross_validate(dataset, settings)
    fitted = fit(dataset.x, dataset.y, dataset.features, settings)
    when = (trained_at or datetime.now(UTC)).replace(microsecond=0)

    folder.mkdir(parents=True, exist_ok=True)
    (folder / MODEL_FILE).write_text(model_file(dataset, fitted, settings, when), encoding="utf-8")
    card = folder / CARD_FILE
    if not card.exists():
        card.write_text(render_card(dataset, settings, cv, fitted), encoding="utf-8")
    model = load_model(folder, rules)
    report = render_report(
        dataset, settings, cv, fitted, version=model.version, sklearn_version=sklearn.__version__
    )
    (folder / "report.html").write_text(report, encoding="utf-8")
    return folder


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="pnpm ml:train", description=__doc__.split("\n")[0])
    parser.add_argument("dataset", type=Path, help="the table from pnpm ml:dataset")
    parser.add_argument("--model", required=True, help="model id, such as course-v2")
    parser.add_argument("--mode", required=True, choices=["course", "lab"])
    parser.add_argument("--data", required=True, help="what the table is, in a sentence")
    parser.add_argument("--synthetic", action="store_true", help="the data is made up")
    parser.add_argument("--seed", type=int, default=DEFAULT_SEED)
    parser.add_argument("--force", action="store_true", help="replace an existing model")
    args = parser.parse_args(argv)
    if not args.model.startswith(f"{args.mode}-"):
        parser.error(f"a {args.mode} model's id starts with {args.mode}-")
    path = (
        args.dataset
        if args.dataset.is_absolute()
        else Path(os.environ.get("INIT_CWD", ".")) / args.dataset
    )
    settings = Settings(
        model_id=args.model,
        mode=args.mode,
        data=args.data,
        synthetic=args.synthetic,
        seed=args.seed,
    )
    try:
        folder = train(path, settings, force=args.force)
    except (DatasetError, FileExistsError) as error:
        print(error, file=sys.stderr)
        return 1
    print(f"Wrote {folder}: model.json, report.html and, if it was missing, {CARD_FILE}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
