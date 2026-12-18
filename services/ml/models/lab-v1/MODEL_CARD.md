# Model card: lab-v1

**Trained on synthetic data.** It learned the rules of the seed script's made-up participants and says nothing about real students.

A lab-mode model that estimates whether a participant is struggling: whether their next check-in answer would be frustrated or confused. Logistic regression on 27 features.

## Intended use

Timing support in Tunnelma studies (the `estimated_state` support rule) and research on state estimation. Estimates are logged as `state.estimate` events and never shown to students.

## Not for

Decisions about individual students, grading or assessment, or anything outside the study that collected the data.

## Data

Synthetic lab sessions from Tunnelma's seed script (pnpm seed --training-data, seed 20261221): 96 made-up participants, a third each fluent, steady and struggling, three sessions of the seven bundled tasks, with webcam and mouse windows every 5 s. No camera was used: a hidden strain level drives their behaviour, their check-in answers and the invented webcam and mouse features alike.

599 answered check-ins from 94 participants; 226 labelled struggling (38%). Training table SHA-256 `9b39c5996ec8317c07a63d11cd8eb8c29381ea0291d76b7339282296eceb7022`.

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
- `faceShare`
- `eyeOpenness`
- `blinksPerMin` (log1p)
- `gazeSpread`
- `headMovement` (log1p)
- `mouseTravel` (log1p)
- `mouseSpeed` (log1p)
- `mouseClicks` (log1p)
- `mouseIdleShare`

## Label

The next check-in answer: `struggling` (frustrated or confused) or `not_struggling` (any other answer). Dismissed and expired check-ins are left out. Features use only events from before the check-in appeared.

## Validation

5-fold cross-validation split by participant, seed 20261218. Mean ± standard deviation over the folds; see report.html for each fold, the confusion matrix and the coefficients.

|                              | Macro-F1    | Balanced accuracy | Accuracy    | ROC AUC     |
| ---------------------------- | ----------- | ----------------- | ----------- | ----------- |
| Model                        | 0.68 ± 0.08 | 0.69 ± 0.07       | 0.69 ± 0.08 | 0.77 ± 0.07 |
| Always the most common label | 0.38 ± 0.00 | 0.50 ± 0.00       | 0.62 ± 0.01 | –           |
| The last check-in answer     | 0.58 ± 0.05 | 0.58 ± 0.05       | 0.63 ± 0.05 | 0.58 ± 0.05 |

## Limitations

- **Synthetic data, and invented signals.** No camera or mouse was involved. The seed script invents each webcam and mouse window from the same hidden strain level that drives its participants' runs and check-in answers: under strain they blink more, move their head and gaze more and move the mouse further. The model learned those invented relations, so its scores say how well the seed script's rules can be recovered, not whether webcam or mouse features say anything about real students. Published work on blinks, head movement and mouse use under stress is mixed. Before a study relies on it, retrain and validate on a pilot's real check-ins and write a new card.
- **The signals add little.** Runs carry most of the weight, as in course-v1: the largest coefficients are failed runs in a row, failed runs and runs in the last five minutes. Head movement and mouse travel come next, at less than half their size. Its ROC AUC (0.77) is above course-v1's (0.72), but the two were trained on different simulated participants, so the difference is not a measured gain from the signals.
- **Both signals, or no estimate.** Every row has webcam and mouse windows from the minute before the check-in. Without both, the API stores an `unknown` estimate with the error `no_signals` and does not call the model. A participant who declined either signal, or whose camera never started, therefore gets no estimate, and the `estimated_state` rule is never triggered for them.
- **Webcam features are not checked against real faces.** Tunnelma's end-to-end test runs the face worker on the browser's fake camera, which shows no face; it checks that windows are computed, uploaded and exported, not that blink, gaze or head values are right. The features come from MediaPipe's face landmarker and depend on light, glasses, camera angle and skin tone in ways this model has never seen.
- **Modest accuracy.** About two estimates in three are right on participants the model has not seen; 70 of 226 struggling moments are missed and 112 of 373 calm moments are flagged. The `estimated_state` rule therefore waits for several estimates in a row, and an estimate should only time a hint, never decide anything about a person.
- **Self-reported label.** The label is what the participant chose to answer: frustrated and confused count as struggling, everything else as not. Some answers are guesses or courtesy, and a frustrated moment that was never asked about is not in the data.
- **Early minutes.** 366 of the 599 rows come from a task's first two minutes, often before any run. Struggling answers are rare there (24%, against 60% later), and the model mostly says not struggling until runs give it something to go on.
- **Solo sessions only.** Every row is from a solo session; the `estimated_state` rule is limited to solo sessions.
- **Whole minutes.** Course features are counted in whole session minutes, signal features over the last minute of windows, and the service estimates at most once a minute, so a change shows up a minute or more after it happens.
- **No fairness check.** Tunnelma collects no demographic data, so the model cannot be checked for groups it serves worse, which matters more for webcam features than for runs.

## How to retrain

The training table is in the repository as `services/ml/training/data/lab-v1.csv`, so this exact model can be rebuilt (its coefficients are checked by a test):

```sh
pnpm ml:train services/ml/training/data/lab-v1.csv --model lab-v1 --mode lab \
  --synthetic --data "…" --force
```

The table came from `pnpm seed --training-data`: export the closed study "Demo: lab training data" and build the table with `--lab`, which keeps only check-ins with webcam and mouse windows in the minute before. For a model from a real lab study, do the same with its export and give the new model a new id (`lab-v2`) so earlier `state.estimate` events stay traceable:

```sh
pnpm ml:dataset export.zip --lab --out dataset.csv
pnpm ml:train dataset.csv --model lab-v2 --mode lab --data "…"
```
