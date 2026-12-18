"""The training table, as `pnpm ml:dataset` writes it from a study export.

One row per answered check-in: who and when (the meta columns), the label, and the features of
the moment the check-in appeared. Every other column is a feature, and the mode decides which
features are allowed: in course mode only the course allowlist, never anything that suggests
keystroke timing, the mouse or the face. A dataset that breaks this is refused before training.
"""

from __future__ import annotations

import csv
import hashlib
import io
import math
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from app.features import FeatureRules, Mode
from app.models import LABELS

META_COLUMNS = (
    "participantId",
    "sessionId",
    "conditionId",
    "groupId",
    "checkinId",
    "taskId",
    "atMs",
    "answer",
    "label",
)


class DatasetError(ValueError):
    """The table cannot be trained on."""


@dataclass(frozen=True)
class Dataset:
    features: tuple[str, ...]
    x: np.ndarray  # (rows, features)
    y: np.ndarray  # (rows,): 1 for struggling
    participants: np.ndarray  # (rows,): participant ids, for splitting by participant
    sha256: str  # of the file, for the report


def check_columns(features: list[str], mode: Mode, rules: FeatureRules) -> None:
    """Refuses features a model of this mode may not read."""
    if not features:
        raise DatasetError("The table has no feature columns.")
    if len(set(features)) != len(features):
        raise DatasetError("The table names a feature column twice.")
    if mode == "course":
        biometric = rules.biometric_names(features)
        if biometric:
            raise DatasetError(
                "Course models never read keystroke timing, the mouse or the face; the table has "
                f"{', '.join(biometric)}."
            )
    outside = [name for name in features if name not in rules.allowed(mode)]
    if outside:
        raise DatasetError(
            f"{', '.join(outside)} {'is' if len(outside) == 1 else 'are'} not among the {mode} "
            "features in packages/shared/src/ml.ts."
        )


def load_dataset(path: Path, mode: Mode, rules: FeatureRules) -> Dataset:
    raw = path.read_bytes()
    reader = csv.reader(io.StringIO(raw.decode("utf-8")))
    header = next(reader, None)
    if header is None:
        raise DatasetError(f"{path.name} is empty.")
    missing = [name for name in META_COLUMNS if name not in header]
    if missing:
        raise DatasetError(f"{path.name} lacks {', '.join(missing)}: is it from pnpm ml:dataset?")
    features = [name for name in header if name not in META_COLUMNS]
    check_columns(features, mode, rules)

    index = {name: i for i, name in enumerate(header)}
    rows: list[list[float]] = []
    labels: list[int] = []
    participants: list[str] = []
    for line, cells in enumerate(reader, start=2):
        if len(cells) != len(header):
            raise DatasetError(f"Line {line} has {len(cells)} cells, not {len(header)}.")
        label = cells[index["label"]]
        if label not in LABELS:
            raise DatasetError(f"Line {line}: the label must be one of {', '.join(LABELS)}.")
        try:
            values = [float(cells[index[name]]) for name in features]
        except ValueError as error:
            raise DatasetError(f"Line {line}: every feature must be a number.") from error
        if not all(math.isfinite(v) for v in values):
            raise DatasetError(f"Line {line}: every feature must be finite.")
        rows.append(values)
        labels.append(LABELS.index(label))
        participants.append(cells[index["participantId"]])
    if len(set(labels)) < 2:
        raise DatasetError("The table needs rows of both labels.")
    return Dataset(
        features=tuple(features),
        x=np.array(rows, dtype=np.float64),
        y=np.array(labels, dtype=np.int64),
        participants=np.array(participants),
        sha256=hashlib.sha256(raw).hexdigest(),
    )
