# services/ml

Python + FastAPI service for state-estimation models. **Planned for Phase 4; empty for now.**

What will live here (see `docs/REUSE_PLAN.md` §3 for the sources):

- An inference API (`/infer`, `/health`) that checks the input shape and returns model info with every answer.
- A non-biometric model first: it estimates states such as frustration or confusion from coding events and check-ins, so it also works in `course` mode.
- Biometric features (lab mode only): features computed in the browser, never video.
- Training with participant-grouped cross-validation and baselines, plus a model card for each model.

The API keeps working when this service is down: it falls back to "unknown".

Tests will use pytest, and CI will get a pytest job once the service exists.
