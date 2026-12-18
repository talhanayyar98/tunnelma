"""Model folders written on the fly, so each test states exactly the model it needs."""

from __future__ import annotations

import json
from pathlib import Path

# A small course model: two counts that get log1p and one share.
COURSE_FEATURES = ["failedRuns5m", "minutesSinceRun", "lastPassShare"]


def model_data(model_id: str = "course-test", **overrides: object) -> dict[str, object]:
    mode = "lab" if model_id.startswith("lab-") else "course"
    features = overrides.get("features", COURSE_FEATURES)
    assert isinstance(features, list)
    data: dict[str, object] = {
        "format": 1,
        "id": model_id,
        "mode": mode,
        "kind": "logistic_regression",
        "synthetic": True,
        "data": "Hand-written for the tests.",
        "trainedAt": "2026-12-18T12:00:00Z",
        "features": features,
        "log1p": [name for name in features if name in ("failedRuns5m", "minutesSinceRun")],
        "mean": [0.5] * len(features),
        "std": [2.0] * len(features),
        "coefficients": [1.0] * len(features),
        "intercept": -0.25,
        "labels": ["not_struggling", "struggling"],
    }
    data.update(overrides)
    return data


def write_model(
    models_dir: Path,
    model_id: str = "course-test",
    *,
    card: str | None = "# Test model\n\nFor the tests only.\n",
    **overrides: object,
) -> Path:
    folder = models_dir / model_id
    folder.mkdir(parents=True)
    (folder / "model.json").write_text(json.dumps(model_data(model_id, **overrides), indent=2))
    if card is not None:
        (folder / "MODEL_CARD.md").write_text(card)
    return folder
