# Models

One folder per model, named after the model's id. A model id starts with the mode it is for: `course-` models read task-level events only and may be used in any study; `lab-` models may also read webcam and mouse windows and are refused in course studies.

Each folder holds three files:

- `model.json`: the model, as training writes it.
- `MODEL_CARD.md`: what the model is for and not for, its data, features, label, validation and limitations. The service refuses a model without one.
- `report.html`: the training report, with each cross-validation fold, the baselines, the confusion matrix and the coefficients. The service does not read it.

The service loads every folder when it starts and refuses to start if any model fails a check, so it never gives estimates from a broken model.

## `model.json`

| Field | Meaning |
| --- | --- |
| `format` | `1`. |
| `id` | The model id, the same as the folder's name. |
| `mode` | `course` or `lab`, the same as the start of the id. |
| `kind` | `logistic_regression`. |
| `synthetic` | `true` if the model was trained on synthetic data, so it says nothing about real students. |
| `data` | What it was trained on, in a sentence (for example the seed version). |
| `trainedAt` | When it was trained (ISO 8601 with a time zone). |
| `features` | The feature names it reads, in order. Course models may only use the course features in [`packages/shared/src/ml.ts`](../../../packages/shared/src/ml.ts), lab models the lab features. |
| `log1p` | The features that get `log1p` (heavy-tailed counts) before scaling. |
| `mean`, `std` | The scaler fitted on the training data, one value per feature, after `log1p`. Every `std` is above 0. |
| `coefficients`, `intercept` | The logistic regression on the scaled features. |
| `labels` | `["not_struggling", "struggling"]`: the model gives the probability of the second. |

An estimate is `log1p` on the named features (negative values count as 0), then `(x - mean) / std`, then the logistic function of `coefficients · x + intercept`. The probability is rounded to 4 places, and the state is `struggling` at 0.5 or above.

The service reports the first 12 hex digits of the file's SHA-256 as the model's version, so each `state.estimate` event names the exact weights it came from.
