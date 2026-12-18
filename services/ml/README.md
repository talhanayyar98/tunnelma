# services/ml

The ML service estimates whether a participant is struggling, from features the API computes. It is optional: without it, estimates are `unknown` and the rest of Tunnelma works as before.

- **No state, no database.** The API sends named feature values and gets an estimate back. Training reads a study export, never the database, so withdrawn participants never end up in training data.
- **Course models never read biometric signals.** The features a course model may read are an allowlist in [`packages/shared/src/ml.ts`](../../packages/shared/src/ml.ts): runs, errors, test results, pauses in whole minutes, hints and check-in answers. `app/features.json` is a generated copy (`pnpm ml:features`); `pnpm check` and CI fail when it is out of date. The service refuses to start with a course model that reads anything else, and refuses any request that sends a course model a keystroke, mouse or face feature.
- **Only the API can reach it.** In Docker it publishes no port and shares an internal network with the API alone, with no route out.

It ships two models, both trained on synthetic data: `course-v1` for course studies ([model card](models/course-v1/MODEL_CARD.md)) and `lab-v1` for lab studies, which also reads the last minute of webcam and mouse features ([model card](models/lab-v1/MODEL_CARD.md)).

## Running it

You need [uv](https://docs.astral.sh/uv/); it installs Python 3.13 if needed.

```sh
pnpm ml:dev     # http://127.0.0.1:4100, reloads when app/ changes
pnpm ml:check   # ruff and pytest, as CI runs them
```

In Docker, `docker compose up --build` starts it as the `ml` service. Models are loaded when the service starts: restart it after adding or changing one.

## API

Errors use the API's shape, `{ "error": { "code", "message", "details"? } }`.

| Route | What it does |
| --- | --- |
| `GET /health` | `{ "status": "ok", "models": ["course-v1", "lab-v1"] }` |
| `GET /v1/models` | Every model with its id, mode, version, SHA-256, `synthetic`, training data, `trainedAt`, features, labels and model card. |
| `POST /v1/estimate` | One estimate (below). |

```json
{ "model": "course-v1", "mode": "course", "features": { "failedRuns5m": 3, "...": 0 } }
```

`mode` is the study's mode. The reply names the model and the exact version used:

```json
{
  "model": { "id": "course-v1", "version": "3f2a9c1b7d4e", "synthetic": true },
  "state": "struggling",
  "probability": 0.8132
}
```

| Code | Status | When |
| --- | --- | --- |
| `invalid_request` | 400 | The body is not valid. |
| `not_found` | 404 | No such model or route. |
| `model_not_allowed` | 400 | A course study asked a lab model. |
| `biometric_not_allowed` | 400 | A course model was sent a feature that suggests keystroke timing, the mouse or the face. |
| `invalid_features` | 400 | Features are missing, extra or not finite; `details` lists them. |

## Models

One folder per model in `models/`, with `model.json`, `MODEL_CARD.md` and the training report. The format, and how an estimate is computed from it, is in [models/README.md](models/README.md). Any model that fails a check stops the service at startup.

## Training

```sh
pnpm ml:dataset export.zip --out dataset.csv        # one row per answered check-in
pnpm ml:train dataset.csv --model course-v2 --mode course --data "what the data is"
```

For a lab model, build the table with `pnpm ml:dataset export.zip --lab`: it adds the webcam and mouse features of the minute before each check-in, and leaves out check-ins without both. Then train with `--mode lab`.

`pnpm ml:dataset` turns a study export into a table: for each answered check-in, the course features of the moment it appeared (from events before it only) and the answer as the label (`struggling` for frustrated or confused). `pnpm ml:train` checks the table (a course model gets no keystroke, mouse or face column), cross-validates logistic regression in five folds split by participant against two baselines (always the most common label, and the last check-in answer), fits the model on every row and writes `models/<id>/`: `model.json`, `report.html` with the folds, confusion matrix and coefficients, and a first `MODEL_CARD.md` whose limitations you write by hand. Pass `--synthetic` for made-up data and `--force` to replace a model; a card that exists is never overwritten. The same table and seed give the same model.

scikit-learn is in the `train` dependency group: it is installed for development and CI but not in the Docker image, which only computes estimates.

`course-v1` and `lab-v1` were trained on `pnpm seed --training-data`, which adds two closed synthetic studies of 96 participants each, one of them a lab study with made-up webcam and mouse windows. Their tables are in `training/data/`, and a test rebuilds each model from its table.

## Dependencies

`pyproject.toml` and `uv.lock`, managed with `uv add` and `uv lock`. As with pnpm's release-age check, uv ignores releases from the last day (`exclude-newer`). The Docker image installs from the lockfile only, without the development tools.
