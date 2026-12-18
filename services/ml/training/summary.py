"""Cross-validation numbers as the report and the card show them."""

from __future__ import annotations

from collections.abc import Callable, Sequence

import numpy as np

from training.results import Fold, Scores

Metric = Callable[[Scores], float | None]

METRICS: dict[str, Metric] = {
    "Macro-F1": lambda s: s.macro_f1,
    "Balanced accuracy": lambda s: s.balanced_accuracy,
    "Accuracy": lambda s: s.accuracy,
    "ROC AUC": lambda s: s.auc,
}


def mean_sd(values: Sequence[float | None]) -> str:
    """Mean ± standard deviation over folds, or – when the metric is undefined."""
    known = [v for v in values if v is not None]
    if not known:
        return "–"
    return f"{np.mean(known):.2f} ± {np.std(known):.2f}"


def comparison(folds: Sequence[Fold]) -> list[tuple[str, dict[str, str]]]:
    """For the model and each baseline: every metric as mean ± sd over the folds."""
    rows: list[tuple[str, dict[str, str]]] = [
        ("Model", {name: mean_sd([m(f.model) for f in folds]) for name, m in METRICS.items()}),
        (
            "Always the most common label",
            {name: mean_sd([m(f.majority) for f in folds]) for name, m in METRICS.items()},
        ),
    ]
    if all(f.last_answer is not None for f in folds):
        rows.append(
            (
                "The last check-in answer",
                {
                    name: mean_sd([m(f.last_answer) for f in folds if f.last_answer is not None])
                    for name, m in METRICS.items()
                },
            )
        )
    return rows
