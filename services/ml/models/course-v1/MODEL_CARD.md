# Model card: course-v1

**Trained on synthetic data.** It learned the rules of the seed script's made-up participants and says nothing about real students.

A course-mode model that estimates whether a participant is struggling: whether their next check-in answer would be frustrated or confused. Logistic regression on 18 features.

## Intended use

Timing support in Tunnelma studies (the `estimated_state` support rule) and research on state estimation. Estimates are logged as `state.estimate` events and never shown to students.

## Not for

Decisions about individual students, grading or assessment, or anything outside the study that collected the data.

## Data

Synthetic sessions from Tunnelma's seed script (pnpm seed --training-data, seed 20261218): 96 made-up participants, a third each fluent, steady and struggling, three sessions of the seven bundled tasks. A hidden strain level drives both their behaviour and their check-in answers.

590 answered check-ins from 94 participants; 228 labelled struggling (39%). Training table SHA-256 `8c5239ea2f5293c88799ec0e9a7c3ef894ace7e24fba37155f0e7814562764db`.

## Features

- `minutesOnTask` (log1p)
- `runs5m` (log1p)
- `failedRuns5m` (log1p)
- `errorRuns5m` (log1p)
- `failedRunsInARow` (log1p)
- `lastPassShare`
- `bestPassShare`
- `minutesSinceRun` (log1p)
- `idleMinutesAfterFail` (log1p)
- `editMinutes5m` (log1p)
- `hiddenMinutes5m` (log1p)
- `hintsOnTask` (log1p)
- `checkinEngaged`
- `checkinConfused`
- `checkinFrustrated`
- `checkinBored`
- `checkinCurious`
- `checkinNeutral`

## Label

The next check-in answer: `struggling` (frustrated or confused) or `not_struggling` (any other answer). Dismissed and expired check-ins are left out. Features use only events from before the check-in appeared.

## Validation

5-fold cross-validation split by participant, seed 20261218. Mean ± standard deviation over the folds; see report.html for each fold, the confusion matrix and the coefficients.

|                              | Macro-F1    | Balanced accuracy | Accuracy    | ROC AUC     |
| ---------------------------- | ----------- | ----------------- | ----------- | ----------- |
| Model                        | 0.66 ± 0.03 | 0.67 ± 0.04       | 0.67 ± 0.03 | 0.72 ± 0.04 |
| Always the most common label | 0.38 ± 0.00 | 0.50 ± 0.00       | 0.61 ± 0.01 | –           |
| The last check-in answer     | 0.56 ± 0.05 | 0.56 ± 0.05       | 0.61 ± 0.05 | 0.56 ± 0.05 |

## Limitations

- **Synthetic data.** The seed script decides how strain shows in behaviour (it rises with each failed run; under strain its participants think longer, rerun with little change and look away more often) and how it shows in the answers. The model learned those rules, so its scores say how well the rules can be recovered, not how well it would do with students. Real students can struggle without running anything, or run often while doing fine. Before a study relies on it, retrain and validate on a pilot's real check-ins and write a new card.
- **Modest accuracy.** About two estimates in three are right on participants the model has not seen; one struggling moment in three is missed and one calm moment in three is flagged. The `estimated_state` rule therefore waits for several estimates in a row, and an estimate should only time a hint, never decide anything about a person.
- **Self-reported label.** The label is what the participant chose to answer: frustrated and confused count as struggling, everything else as not. Some answers are guesses or courtesy, and a frustrated moment that was never asked about is not in the data.
- **Early minutes.** 263 of the 590 rows come from a task's first two minutes, often before any run. Struggling answers are rare there (22%, against 52% later), and the model mostly says not struggling until runs give it something to go on. The last check-in answer carries almost no weight.
- **Solo sessions only.** Every row is from a solo session. Group work feeds the whole group's runs and edits into each member's features, which this model has never seen; the `estimated_state` rule is limited to solo sessions for this reason.
- **Whole minutes.** Features are counted in whole session minutes and the service estimates at most once a minute, so a change shows up a minute or more after it happens.
- **No fairness check.** Tunnelma collects no demographic data, so the model cannot be checked for groups it serves worse.

## How to retrain

The training table is in the repository as `services/ml/training/data/course-v1.csv`, so this exact model can be rebuilt (its coefficients are checked by a test):

```sh
pnpm ml:train services/ml/training/data/course-v1.csv --model course-v1 --mode course \
  --synthetic --data "…" --force
```

For a model from a real study, export the study and build the table first; give the new model a new id (`course-v2`) so earlier `state.estimate` events stay traceable:

```sh
pnpm ml:dataset export.zip --out dataset.csv
pnpm ml:train dataset.csv --model course-v2 --mode course --data "…"
```
