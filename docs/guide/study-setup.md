# Setting up a study

A study is set up on the researcher dashboard, in its tabs: **Setup, Schedule, Conditions, Questionnaires, Participants, Sessions, Groups, Data quality** and **Activity**. Every change is saved as a draft of the form until you press **Save**, and is written to the Activity log with who made it.

![A study's Setup tab](images/study-setup.png)

## 1. Tasks and task sets

Tunnelma ships seven Python tasks for beginners, on the **Tasks** page. You can add your own:

- **New task:** a title, a description in Markdown, the starter code, a reference solution (never shown to students or exported), hidden tests, and scripted hints in order. **Test this task** checks in your browser that the solution passes every test and the starter code fails at least one; **Preview** shows the task as students see it.
- **Import from YAML:** a `*.task.yaml` file, or a task set file with its tasks, in the format of `packages/tasks/tasks/`.

Every change to a task makes a new **version**, identified by a hash of its content. A study fixes the exact version of each task when it opens, so editing a task never changes a study that is already running. Exports contain the versions each session used.

A **task set** is an ordered list of tasks, such as "Week 1: loops". Make one on the **Task sets** page for each session you plan.

## 2. The study

**New study** asks for a title and the mode. On the **Setup** tab:

- **Mode:** `course` records coding events and self-reports only; `lab` can also record webcam and mouse features. It can change only while the study is a draft. Read [modes.md](../ethics/modes.md) before choosing.
- **Participants see:** English or Finnish, for every page participants see and the texts written for them. It cannot change once the study has opened. The dashboard stays in English.
- **Keep data for (days after closing):** this many days after the study closes, its participant data (participants, consents, sessions, events, groups) is deleted; the study's settings stay. Researchers are warned before it happens. Leave it empty only if your data management plan says how and when you delete them by hand.
- **Lab signals** (lab studies): webcam features and mouse features, each recorded only for participants who agree to it.
- **Consent text:** the text participants read and agree to before joining, in Markdown. It starts as a template in the study's language; replace it with your approved text ([consent.md](../ethics/consent.md)), and link your privacy notice from it.
- **Check-ins:** the "How are you feeling right now?" card. By default six answers (engaged, confused, frustrated, bored, curious, neutral), about every 5 minutes of task time, after 3 failed runs within 2 minutes, and after 90 seconds without editing following a failed run. Answer ids stay the same across languages, so answers can be compared. Valence and arousal sliders can be added.
- **Generated hints** and **State estimation:** see below.

## 3. The schedule

On the **Schedule** tab, add one session per sitting and choose its task set. A session can have:

- **an opening time:** it cannot start earlier (participants who come early see when it opens);
- **a minimum gap** in hours after the participant's previous session.

Participants do the sessions in order, each once. A session that timed out (no events for `SESSION_TIMEOUT_MINUTES`, 120 by default) can be started again as a new attempt.

## 4. Conditions

On the **Conditions** tab, add up to eight conditions and choose how participants are assigned:

- **Balanced blocks:** each block of participants has every condition equally often, in random order. The usual choice.
- **At random:** each participant independently; group sizes can differ.
- **Chosen in advance:** you choose the condition when you make personal codes on the Participants page; the join code does not work.

Each condition has its **support**:

- **No support:** triggers are only logged, so you can see when a hint _would_ have appeared.
- **Scripted hints:** the task's own hints, then the general hints you write for the condition.
- **Generated hints:** written by a language model, with scripted ones when it fails, times out or is not configured.

and its **triggers**: after failed runs, after a failed run and no editing, after a check-in answer (such as "frustrated"), or after the state estimate says "struggling", with limits on how soon and how often hints appear. Every hint shows participants why it appeared.

### Group work

A condition can be for **one student** or **a group** (pairs by default). Group conditions add:

- **How groups form:** from the waiting room, as participants arrive (anew each session), or in **teams you make** on the Participants page (the same team every session; needs conditions chosen in advance);
- how long a participant waits before they may start alone;
- a **shared editor** with presence, **chat** beside the task, and optional **driver and navigator roles** that swap every few minutes;
- collaboration scripts: **explain before a run**, and a **turn-taking nudge** when one member does most of the typing, each either shown to students or only logged.

![A group condition](images/conditions.png)

## 5. Generated hints and state estimation

- **Generated hints** (Setup tab) need a model key on the server ([deploy.md](deploy.md#generated-hints)). Choose the model, the prompt version and a time limit; **Try a hint** shows what a model would answer for a made-up student or group before any participant sees one. Every request and reply is logged and exported. **Pause generated hints** switches to scripted hints at once, for example if the model misbehaves during a class.
- **State estimation** (Setup tab): a model that estimates once a minute whether a participant is struggling. It is off by default. The shipped models are trained on synthetic data and are labelled so; they are for trying the pipeline, not for deciding anything about students. Estimates are never shown to participants; they can trigger hints if a condition says so.

## 6. Questionnaires

On the **Questionnaires** tab, add questionnaires from a template or from scratch, and choose **when** each is asked: before a session (`pre`), after it (`post`) or once after the last session (`end`), and in which sessions. Templates: raw NASA-TLX, and a technology acceptance placeholder to replace with your validated items. Items can be Likert scales, choices or free text, each with a subscale and reverse scoring; the export includes the codebook and the subscale means.

Use only published, validated translations of questionnaires; Tunnelma does not translate them.

## 7. Try it, then open it

1. On **Participants**, make a few **test codes** ("trying the study", T codes). Test participants are marked `isTest` and left out of analyses.
2. Open the study's join page with a test code in a private window, and go through a whole session as a student would: consent, tasks, check-ins, hints, questionnaires.
3. Look at the session on the **Sessions** tab and download the export (the button at the top of every study page).
4. When the study is ready, set **Status** to `active` (**Open the study?**). From then on the task versions, the language and the lab signals are fixed.
5. Hand out the join code or its link: **Copy code** and **Copy link** are at the top of the Setup tab. For conditions or teams chosen in advance, make **personal codes** on the Participants page instead and hand each participant theirs; they are shown only once, so save or print them.

Close the study (`closed`) when the last session is over: no new sessions can start. Its data is deleted after the retention period.
