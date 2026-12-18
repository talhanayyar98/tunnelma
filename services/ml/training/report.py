"""The training report: one self-contained HTML page with the evidence behind a model card."""

from __future__ import annotations

from html import escape

import numpy as np

from app.models import LABELS, THRESHOLD
from training.dataset import Dataset
from training.results import CrossValidation, Fitted, Scores, Settings
from training.summary import METRICS, comparison

STYLE = """
body { font: 15px/1.5 system-ui, sans-serif; color: #0f172a; margin: 2rem auto; max-width: 60rem;
  padding: 0 1rem; }
h1 { font-size: 1.6rem; margin-bottom: 0.2rem; }
h2 { font-size: 1.15rem; margin-top: 2rem; border-bottom: 1px solid #e2e8f0; }
table { border-collapse: collapse; margin: 0.5rem 0; }
th, td { padding: 0.25rem 0.7rem; border-bottom: 1px solid #e2e8f0; text-align: right; }
th:first-child, td:first-child { text-align: left; }
.note { background: #fef3c7; border-left: 4px solid #f59e0b; padding: 0.6rem 0.9rem; }
.muted { color: #64748b; }
code { font-size: 0.9em; }
"""


def table(header: list[str], rows: list[list[str]]) -> str:
    head = "".join(f"<th>{escape(h)}</th>" for h in header)
    body = "".join(
        "<tr>" + "".join(f"<td>{escape(cell)}</td>" for cell in row) + "</tr>" for row in rows
    )
    return f"<table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table>"


def number(value: float | None) -> str:
    return "–" if value is None else f"{value:.2f}"


def fold_row(name: str, scores: Scores | None) -> list[str]:
    if scores is None:
        return [name, "–", "–", "–", "–"]
    return [name, *(number(metric(scores)) for metric in METRICS.values())]


def render_report(
    dataset: Dataset,
    settings: Settings,
    cv: CrossValidation,
    fitted: Fitted,
    *,
    version: str,
    sklearn_version: str,
) -> str:
    struggling = int(dataset.y.sum())
    participants = len(np.unique(dataset.participants))
    synthetic = (
        '<p class="note"><strong>Synthetic data.</strong> This model learned the rules of the '
        "seed script's made-up participants. It says nothing about real students.</p>"
        if settings.synthetic
        else ""
    )

    folds = []
    for i, fold in enumerate(cv.folds, start=1):
        folds.append(
            fold_row(f"Fold {i} ({fold.rows} rows, {fold.participants} people)", fold.model)
        )
    summary = [[name, *values.values()] for name, values in comparison(cv.folds)]
    confusion = cv.confusion
    order = np.argsort(-np.abs(fitted.coefficients))
    coefficients = [
        [
            fitted.features[i],
            f"{fitted.coefficients[i]:+.3f}",
            "yes" if fitted.features[i] in fitted.log1p else "",
            f"{fitted.mean[i]:.3f}",
            f"{fitted.std[i]:.3f}",
        ]
        for i in order
    ]
    settings_rows = [
        ["Model", "logistic regression (scikit-learn, lbfgs), balanced class weights"],
        ["Regularisation alpha (1/C)", f"{settings.alpha}"],
        ["Cross-validation", f"{settings.folds} folds, split by participant, stratified by label"],
        ["Seed", str(settings.seed)],
        ["Threshold", f"struggling at a probability of {THRESHOLD} or more"],
        ["scikit-learn", sklearn_version],
        ["Training table SHA-256", dataset.sha256],
    ]
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Training report: {escape(settings.model_id)}</title>
<style>{STYLE}</style>
</head>
<body>
<h1>Training report: {escape(settings.model_id)}</h1>
<p class="muted">{escape(settings.mode)} model, version {escape(version)}</p>
{synthetic}
<h2>Data</h2>
<p>{escape(settings.data)}</p>
{
        table(
            ["", ""],
            [
                ["Rows (answered check-ins)", str(len(dataset.y))],
                ["Participants", str(participants)],
                [
                    "Labelled struggling",
                    f"{struggling} ({struggling / len(dataset.y):.0%})",
                ],
                ["Features", str(len(dataset.features))],
            ],
        )
    }
<h2>Cross-validation against the baselines</h2>
<p>Mean ± standard deviation over the folds. Each fold is scored on participants the model did
not see.</p>
{table(["", *METRICS], summary)}
<h2>Each fold</h2>
{table(["Model", *METRICS], folds)}
<h2>Confusion matrix (every row, predicted by the fold that held it out)</h2>
{
        table(
            ["Answer \\ predicted", *LABELS],
            [
                [LABELS[0], str(confusion[0, 0]), str(confusion[0, 1])],
                [LABELS[1], str(confusion[1, 0]), str(confusion[1, 1])],
            ],
        )
    }
<h2>Coefficients of the final model (fitted on every row)</h2>
<p>On standardised features: a positive coefficient raises the probability of struggling.</p>
{table(["Feature", "Coefficient", "log1p", "Mean", "Std"], coefficients)}
<h2>Settings</h2>
{table(["", ""], settings_rows)}
</body>
</html>
"""
