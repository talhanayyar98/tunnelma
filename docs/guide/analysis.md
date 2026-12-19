# Analysis

[notebook/analysis.ipynb](notebook/analysis.ipynb) is a sample Jupyter notebook for one study's export. It is a starting point to copy and change, not an analysis plan. It:

1. leaves out test participants, and demo data mixed into a real study, and shows who took part and how their sessions ended;
2. draws one session's timeline: tasks, runs (passed or failed), check-in answers, hints, and the state estimate if the study had one;
3. shows the share of each check-in answer per condition;
4. turns the questionnaire scores into columns and joins them to the sessions;
5. compares each condition with the first one, per participant, on the share of tasks solved, failed runs, check-ins answered, hints rated helpful, and every questionnaire subscale.

![One session's timeline in the notebook](images/notebook-timeline.png)

## Running it

You need [uv](https://docs.astral.sh/uv/); it installs Python 3.13 and the packages (pandas, matplotlib, SciPy, JupyterLab) in `docs/guide/notebook/.venv`.

```sh
cd docs/guide/notebook
TUNNELMA_EXPORT=/path/to/export.zip uv run jupyter lab analysis.ipynb
```

To try it on the demo study first, with Tunnelma running locally and the demo seeded ([README.md](README.md#trying-it-on-your-computer)):

```sh
DEMO_PASSWORD=<the admin password you chose> ./demo-export.sh > demo-export.zip
TUNNELMA_EXPORT=demo-export.zip uv run jupyter lab analysis.ipynb
```

It says when the export is demo data: those numbers come from the seed script's simulation and say nothing about students. The notebook in the repository is saved with its results on the demo export, so you can read through it before running anything. CI runs the notebook on the demo export on every change, so it keeps working with the current export format.

R, SPSS or Stata users can read the same CSV files; the [data dictionary](../DATA_DICTIONARY.md) gives every column's type and unit.

## The comparison

- **The unit is the participant.** Each participant's sessions are pooled first (for example, tasks solved out of all their tasks), so nobody counts more than once.
- **Mann–Whitney U**, two-sided, because the outcomes are shares and scale means from small groups, rarely normal.
- **Hedges' g** with its 95 % confidence interval: the difference in pooled standard deviations, corrected for small groups. Positive means the condition scored higher than the reference condition.
- **No p-value below a minimum group size** (`MIN_N = 5` participants per group): with fewer, a test says nothing, so only the medians and the effect size are shown. This is a floor, not a power analysis; plan the sample size before the study.

What the notebook does not do for you:

- **Many outcomes are many tests.** Name the main outcome in advance (ideally in a preregistration), or correct for multiple comparisons.
- **Group work is not independent.** Partners share a task and an editor, so compare group conditions by group (`groups.csv`, `group_members.csv`) or with a multilevel model.
- **Sessions over weeks** are repeated measures of the same participant: for change over time, use a model with participant as a random effect rather than pooling.
- **Drop-out may differ between conditions.** Look at how sessions ended (the first table) before comparing those who stayed.
- **State estimates are not measurements.** The shipped models were trained on synthetic data.

## Citing

Cite Tunnelma ([CITATION.cff](../../CITATION.cff)) with the release you ran and the event schema version from the export's `README.txt`.
