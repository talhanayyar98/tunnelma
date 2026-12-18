import csv
from datetime import UTC, datetime

import numpy as np
import pytest

from app.models import load_model
from training.dataset import META_COLUMNS, DatasetError, load_dataset
from training.results import Settings
from training.train import cross_validate, fit, last_answer_baseline, train

FEATURES = ["failedRunsInARow", "minutesOnTask", "lastPassShare", "checkinConfused"]
WHEN = datetime(2026, 12, 18, 12, tzinfo=UTC)


def write_table(path, features=FEATURES, participants=30, rows_each=8, seed=7):
    """A small fixed table: struggling follows failed runs and a confused last answer."""
    random = np.random.default_rng(seed)
    with path.open("w", newline="") as file:
        writer = csv.writer(file, lineterminator="\n")
        writer.writerow([*META_COLUMNS, *features])
        for p in range(participants):
            for r in range(rows_each):
                values = {
                    "failedRunsInARow": int(random.poisson(1.5)),
                    "minutesOnTask": int(random.integers(0, 15)),
                    "lastPassShare": float(random.choice([0, 0.25, 0.5, 1])),
                    "checkinConfused": int(random.random() < 0.3),
                }
                logit = 1.2 * values["failedRunsInARow"] + 1.5 * values["checkinConfused"] - 2.5
                struggling = random.random() < 1 / (1 + np.exp(-logit))
                meta = [f"P{p}", f"S{p}", "C1", "", f"K{p}-{r}", "py-loops", r * 60_000]
                label = "struggling" if struggling else "not_struggling"
                writer.writerow(
                    [*meta, "confused" if struggling else "engaged", label]
                    + [values.get(name, 1.0) for name in features]
                )
    return path


def settings(model_id="course-test", mode="course"):
    return Settings(
        model_id=model_id, mode=mode, data="A fixed table for the tests.", synthetic=True
    )


def test_reads_the_table(tmp_path, rules):
    dataset = load_dataset(write_table(tmp_path / "t.csv"), "course", rules)
    assert dataset.features == tuple(FEATURES)
    assert dataset.x.shape == (240, 4)
    assert set(dataset.y) == {0, 1}
    assert len(set(dataset.participants)) == 30
    assert len(dataset.sha256) == 64


# The guard (plan §3): course-mode training refuses keystroke timing, mouse or face columns.
@pytest.mark.parametrize("column", ["keyIntervalMean", "mouseTravel", "faceShare", "typingSpeed"])
def test_course_training_refuses_a_biometric_column(tmp_path, rules, column):
    path = write_table(tmp_path / "t.csv", features=[*FEATURES, column])
    with pytest.raises(DatasetError, match=f"never read keystroke timing.*{column}"):
        load_dataset(path, "course", rules)


def test_training_refuses_a_column_outside_the_allowlist(tmp_path, rules):
    path = write_table(tmp_path / "t.csv", features=[*FEATURES, "linesOfCode"])
    with pytest.raises(DatasetError, match="linesOfCode is not among the course features"):
        load_dataset(path, "course", rules)


def test_lab_training_accepts_signals_but_not_typing_timing(tmp_path, rules):
    with_mouse = write_table(tmp_path / "a.csv", features=[*FEATURES, "mouseTravel"])
    assert "mouseTravel" in load_dataset(with_mouse, "lab", rules).features
    with_keys = write_table(tmp_path / "b.csv", features=[*FEATURES, "keyIntervalMean"])
    with pytest.raises(DatasetError, match="keyIntervalMean is not among the lab features"):
        load_dataset(with_keys, "lab", rules)


@pytest.mark.parametrize(
    ("change", "message"),
    [
        (lambda text: text.replace("label,", "outcome,", 1), "lacks label"),
        (lambda text: text.replace("not_struggling", "fine", 1), "label must be one of"),
        (lambda text: text.replace(",struggling,", ",not_struggling,"), "both labels"),
        (lambda text: text.replace("\n", ",x\n", 2).replace(",x", "", 1), "cells"),
    ],
)
def test_refuses_a_broken_table(tmp_path, rules, change, message):
    path = write_table(tmp_path / "t.csv")
    path.write_text(change(path.read_text()))
    with pytest.raises(DatasetError, match=message):
        load_dataset(path, "course", rules)


def test_refuses_a_non_finite_or_missing_value(tmp_path, rules):
    path = write_table(tmp_path / "t.csv")
    lines = path.read_text().splitlines()
    for bad in ("nan", ""):
        changed = [*lines[:1], lines[1].rsplit(",", 1)[0] + f",{bad}", *lines[2:]]
        path.write_text("\n".join(changed) + "\n")
        with pytest.raises(DatasetError, match="Line 2"):
            load_dataset(path, "course", rules)


def test_cross_validation_never_tests_on_a_participant_it_trained_on(tmp_path, rules):
    dataset = load_dataset(write_table(tmp_path / "t.csv"), "course", rules)
    cv = cross_validate(dataset, settings())
    assert len(cv.folds) == 5
    assert sum(f.rows for f in cv.folds) == len(dataset.y)
    assert sum(f.participants for f in cv.folds) == 30
    assert cv.confusion.sum() == len(dataset.y)
    # The planted signal is learnable: the model beats always guessing the common label.
    model = np.mean([f.model.macro_f1 for f in cv.folds])
    majority = np.mean([f.majority.macro_f1 for f in cv.folds])
    assert model > majority + 0.1
    assert all(f.last_answer is not None for f in cv.folds)


def test_the_last_answer_baseline_needs_an_answer_column(tmp_path, rules):
    without = write_table(tmp_path / "t.csv", features=["failedRunsInARow", "minutesOnTask"])
    assert last_answer_baseline(load_dataset(without, "course", rules)) is None


def test_cross_validation_needs_five_participants(tmp_path, rules):
    dataset = load_dataset(write_table(tmp_path / "t.csv", participants=4), "course", rules)
    with pytest.raises(DatasetError, match="at least 5 participants"):
        cross_validate(dataset, settings())


def test_the_same_table_and_seed_give_the_same_model(tmp_path):
    table = write_table(tmp_path / "t.csv")
    first = train(table, settings(), tmp_path / "a", trained_at=WHEN)
    second = train(table, settings(), tmp_path / "b", trained_at=WHEN)
    assert (first / "model.json").read_bytes() == (second / "model.json").read_bytes()


def test_writes_a_model_the_service_loads_with_the_same_probabilities(tmp_path, rules):
    table = write_table(tmp_path / "t.csv")
    folder = train(table, settings(), tmp_path / "models", trained_at=WHEN)
    assert {p.name for p in folder.iterdir()} == {"model.json", "MODEL_CARD.md", "report.html"}
    model = load_model(folder, rules)
    assert model.file.synthetic is True
    assert model.file.log1p == ("failedRunsInARow", "minutesOnTask")

    dataset = load_dataset(table, "course", rules)
    fitted = fit(dataset.x, dataset.y, dataset.features, settings())
    expected = fitted.probability(dataset.x)
    served = [model.estimate(dict(zip(FEATURES, row, strict=True)))[1] for row in dataset.x]
    assert served == pytest.approx(list(expected), abs=1e-4)


def test_keeps_an_existing_model_and_card_unless_forced(tmp_path):
    table = write_table(tmp_path / "t.csv")
    folder = train(table, settings(), tmp_path / "models", trained_at=WHEN)
    (folder / "MODEL_CARD.md").write_text("# Edited by hand\n")
    with pytest.raises(FileExistsError):
        train(table, settings(), tmp_path / "models", trained_at=WHEN)
    train(table, settings(), tmp_path / "models", force=True, trained_at=WHEN)
    assert (folder / "MODEL_CARD.md").read_text() == "# Edited by hand\n"


def test_the_report_and_card_show_the_baselines_and_say_synthetic(tmp_path):
    folder = train(write_table(tmp_path / "t.csv"), settings(), tmp_path / "models")
    report = (folder / "report.html").read_text()
    card = (folder / "MODEL_CARD.md").read_text()
    for text in (report, card):
        assert "Always the most common label" in text
        assert "The last check-in answer" in text
        assert "synthetic" in text.lower()
    assert "Fold 5" in report


def test_the_card_is_written_as_prettier_formats_markdown(tmp_path):
    folder = train(write_table(tmp_path / "t.csv"), settings(), tmp_path / "models")
    blocks = (folder / "MODEL_CARD.md").read_text().strip().split("\n\n")
    for block in blocks:
        lines = block.split("\n")
        if lines[0].startswith("|"):
            assert len({len(line) for line in lines}) == 1, block
        elif not lines[0].startswith(("- ", "```")):
            assert len(lines) == 1, block
