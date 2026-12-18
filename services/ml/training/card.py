"""A first model card, written once when a model folder has none, to complete by hand.

The card is written the way the repository's Prettier settings format Markdown (each paragraph on
one line, table columns padded), so `pnpm check` passes on a freshly trained model.
"""

from __future__ import annotations

from collections.abc import Sequence

import numpy as np

from training.dataset import Dataset
from training.results import CrossValidation, Fitted, Settings
from training.summary import METRICS, comparison


def table(header: Sequence[str], rows: Sequence[Sequence[str]]) -> str:
    """A Markdown table with padded columns, as Prettier writes it."""
    widths = [max(3, len(header[i]), *(len(row[i]) for row in rows)) for i in range(len(header))]

    def line(cells: Sequence[str]) -> str:
        padded = (cell.ljust(width) for cell, width in zip(cells, widths, strict=True))
        return "| " + " | ".join(padded) + " |"

    return "\n".join([line(header), line(["-" * width for width in widths]), *map(line, rows)])


def render_card(dataset: Dataset, settings: Settings, cv: CrossValidation, fitted: Fitted) -> str:
    participants = len(np.unique(dataset.participants))
    struggling = int(dataset.y.sum())
    scores = table(
        ["", *METRICS], [[name, *values.values()] for name, values in comparison(cv.folds)]
    )
    features = "\n".join(
        f"- `{name}`{' (log1p)' if name in fitted.log1p else ''}" for name in fitted.features
    )
    lab = " --lab" if settings.mode == "lab" else ""
    sections = [
        f"# Model card: {settings.model_id}",
        *(
            [
                "**Trained on synthetic data.** It learned the rules of the seed script's made-up "
                "participants and says nothing about real students."
            ]
            if settings.synthetic
            else []
        ),
        f"A {settings.mode}-mode model that estimates whether a participant is struggling: "
        "whether their next check-in answer would be frustrated or confused. Logistic regression "
        f"on {len(fitted.features)} features.",
        "## Intended use",
        "Timing support in Tunnelma studies (the `estimated_state` support rule) and research on "
        "state estimation. Estimates are logged as `state.estimate` events and never shown to "
        "students.",
        "## Not for",
        "Decisions about individual students, grading or assessment, or anything outside the study "
        "that collected the data.",
        "## Data",
        settings.data,
        f"{len(dataset.y)} answered check-ins from {participants} participants; {struggling} "
        f"labelled struggling ({struggling / len(dataset.y):.0%}). Training table SHA-256 "
        f"`{dataset.sha256}`.",
        "## Features",
        features,
        "## Label",
        "The next check-in answer: `struggling` (frustrated or confused) or `not_struggling` (any "
        "other answer). Dismissed and expired check-ins are left out. Features use only events "
        "from before the check-in appeared.",
        "## Validation",
        f"{settings.folds}-fold cross-validation split by participant, seed {settings.seed}. Mean "
        "± standard deviation over the folds; see report.html for each fold, the confusion matrix "
        "and the coefficients.",
        scores,
        "## Limitations",
        "To complete.",
        "## How to retrain",
        "Give a retrained model a new id, so earlier `state.estimate` events stay traceable to "
        "the weights they came from.",
        "```sh\n"
        f"pnpm ml:dataset export.zip{lab} --out dataset.csv\n"
        f'pnpm ml:train dataset.csv --model {settings.model_id} --mode {settings.mode} --data "…"\n'
        "```",
    ]
    return "\n\n".join(sections) + "\n"
