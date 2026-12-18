"""Which features each kind of model may read.

features.json is generated from packages/shared/src/ml.ts (`pnpm ml:features`), the one place
the allowlists are written. Course-mode models read task-level events only: never keystroke
timing, the mouse or the face (docs/ethics/biometrics.md). The service refuses to start if the
copy breaks that rule, so a hand edit cannot let such a feature in.
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

Mode = Literal["course", "lab"]

FEATURES_FILE = Path(__file__).with_name("features.json")


class FeatureRulesError(ValueError):
    """The allowlist file is broken: the service must not start."""


@dataclass(frozen=True)
class FeatureRules:
    course: tuple[str, ...]
    lab: tuple[str, ...]
    biometric: re.Pattern[str]

    def allowed(self, mode: Mode) -> frozenset[str]:
        """The features a model of this mode may read."""
        return frozenset(self.course if mode == "course" else self.lab)

    def biometric_names(self, names: Iterable[str]) -> list[str]:
        """The names that suggest keystroke timing, the mouse or the face."""
        return [name for name in names if self.biometric.search(name)]


def _names(data: dict[str, object], key: str) -> tuple[str, ...]:
    value = data.get(key)
    if not isinstance(value, list) or not value or not all(isinstance(v, str) for v in value):
        raise FeatureRulesError(f"features.json: {key} must be a list of feature names")
    names = tuple(str(v) for v in value)
    if len(set(names)) != len(names):
        raise FeatureRulesError(f"features.json: {key} names a feature twice")
    return names


def load_rules(path: Path = FEATURES_FILE) -> FeatureRules:
    """Reads the allowlists and checks that the course list has no biometric-looking name."""
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise FeatureRulesError("features.json: expected an object")
    pattern = data.get("biometricPattern")
    if not isinstance(pattern, str) or not pattern:
        raise FeatureRulesError("features.json: biometricPattern must be a regular expression")
    rules = FeatureRules(
        course=_names(data, "course"),
        lab=_names(data, "lab"),
        biometric=re.compile(pattern, re.IGNORECASE),
    )
    if not set(rules.course) <= set(rules.lab):
        raise FeatureRulesError("features.json: every course feature must also be a lab feature")
    biometric = rules.biometric_names(rules.course)
    if biometric:
        raise FeatureRulesError(
            "features.json: course features may not suggest keystroke timing, the mouse or the "
            f"face: {', '.join(biometric)}"
        )
    return rules
