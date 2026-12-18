"""Fixtures shared by the tests."""

from __future__ import annotations

from pathlib import Path

import pytest

from app.features import FeatureRules, load_rules


@pytest.fixture(scope="session")
def rules() -> FeatureRules:
    return load_rules()


@pytest.fixture
def models_dir(tmp_path: Path) -> Path:
    folder = tmp_path / "models"
    folder.mkdir()
    return folder
