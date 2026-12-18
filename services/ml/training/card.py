"""A first model card, written once when a model folder has none, to complete by hand."""

from __future__ import annotations

import numpy as np

from training.dataset import Dataset
from training.results import CrossValidation, Fitted, Settings
from training.summary import METRICS, comparison


def render_card(dataset: Dataset, settings: Settings, cv: CrossValidation, fitted: Fitted) -> str:
    participants = len(np.unique(dataset.participants))
    struggling = int(dataset.y.sum())
    rows = "\n".join(
        f"| {name} | {' | '.join(values.values())} |" for name, values in comparison(cv.folds)
    )
    synthetic = (
        "\n**Trained on synthetic data.** It learned the rules of the seed script's made-up "
        "participants and says nothing about real students.\n"
        if settings.synthetic
        else ""
    )
    features = "\n".join(
        f"- `{name}`{' (log1p)' if name in fitted.log1p else ''}" for name in fitted.features
    )
    return f"""# Model card: {settings.model_id}
{synthetic}
A {settings.mode}-mode model that estimates whether a participant is struggling: whether their
next check-in answer would be frustrated or confused. Logistic regression on {len(fitted.features)}
features.

## Intended use

Timing support in Tunnelma studies (the `estimated_state` support rule) and research on state
estimation. Estimates are logged as `state.estimate` events and never shown to students.

## Not for

Decisions about individual students, grading or assessment, or anything outside the study that
collected the data.

## Data

{settings.data}

{len(dataset.y)} answered check-ins from {participants} participants; {struggling} labelled
struggling ({struggling / len(dataset.y):.0%}). Training table SHA-256 `{dataset.sha256}`.

## Features

{features}

## Label

The next check-in answer: `struggling` (frustrated or confused) or `not_struggling` (any other
answer). Dismissed and expired check-ins are left out. Features use only events from before the
check-in appeared.

## Validation

{settings.folds}-fold cross-validation split by participant, seed {settings.seed}. Mean ± standard
deviation over the folds; see report.html for each fold, the confusion matrix and the
coefficients.

| | {" | ".join(METRICS)} |
| --- | {" | ".join("---" for _ in METRICS)} |
{rows}

## Limitations

To complete.

## How to retrain

```sh
pnpm ml:dataset export.zip --out dataset.csv
pnpm ml:train dataset.csv --model {settings.model_id} --mode {settings.mode} --data "…" --force
```
"""
