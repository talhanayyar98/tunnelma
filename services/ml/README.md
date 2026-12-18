# services/ml

The ML service estimates whether a participant is struggling, from features the API computes. It is optional: without it, estimates are `unknown` and the rest of Tunnelma works as before.

- **No state, no database.** The API sends named feature values and gets an estimate back. Training will read a study export, never the database, so withdrawn participants never end up in training data.
- **Course models never read biometric signals.** The features a course model may read are an allowlist in [`packages/shared/src/ml.ts`](../../packages/shared/src/ml.ts): runs, errors, test results, pauses in whole minutes, hints and check-in answers. `app/features.json` is a generated copy (`pnpm ml:features`); `pnpm check` and CI fail when it is out of date. The service refuses to start with a course model that reads anything else, and refuses any request that sends a course model a keystroke, mouse or face feature.
- **Only the API can reach it.** In Docker it publishes no port and shares an internal network with the API alone, with no route out.

No model ships yet, so the service starts with none.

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
| `GET /health` | `{ "status": "ok", "models": ["course-v1"] }` |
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

One folder per model in `models/`, with `model.json` and `MODEL_CARD.md`. The format, and how an estimate is computed from it, is in [models/README.md](models/README.md). Any model that fails a check stops the service at startup.

## Dependencies

`pyproject.toml` and `uv.lock`, managed with `uv add` and `uv lock`. As with pnpm's release-age check, uv ignores releases from the last day (`exclude-newer`). The Docker image installs from the lockfile only, without the development tools.
