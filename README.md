# Tunnelma

**An open research platform for studying emotions in collaborative programming.**

_Tunnelma_ is Finnish for the mood or atmosphere in a room: the feeling a group shares while working together. The name fits what this platform measures.

Students solve programming tasks alone or in pairs in a browser-based code editor. Meanwhile, Tunnelma records what happens on one synchronized timeline: coding activity, errors, short self-reported emotion check-ins and (optionally, with consent) webcam and mouse signals. An AI assistant can give adaptive hints and collaboration prompts. Researchers set up studies and conditions, follow sessions on a dashboard and export clean, labeled datasets.

> **Status:** in active development. See the [Roadmap](#roadmap).

---

## Why

Many students struggle with, and drop out of, introductory programming courses, and emotions such as frustration, confusion and boredom play a large part in that. Researchers in learning sciences need tools that:

- capture **what students do and how they feel** while programming, not only their final grades
- work for **pairs and groups**, not just individual learners
- support **comparing conditions** (for example, no AI help vs. AI hints vs. structured group prompts) over **weeks and courses**
- are **ethical and transparent by design**, in line with GDPR and the EU AI Act

Tunnelma is built to be that tool.

---

## How it works

### A typical session

1. **Consent.** The student reads a plain-language consent screen and chooses what to share. The webcam is always optional.
2. **Task.** The student (or pair) gets a programming exercise in the in-browser editor.
3. **Logging.** Every meaningful action is timestamped: edits, pauses, code runs, errors, test results, hints shown and chat messages.
4. **Check-ins.** A one-click pop-up asks _"How are you feeling?"_ (confused / frustrated / bored / focused / fine) every few minutes and after notable moments, such as several failed runs in a row.
5. **Support.** Depending on the study condition, the AI assistant may offer a hint or a collaboration prompt (for example, _"Explain your idea to your partner before running it"_). Every hint shows **why** it appeared.
6. **Wrap-up.** A short post-session questionnaire (learning, workload, technology acceptance).

### What researchers get

- **Study setup:** create studies, define conditions and assign participants
- **English or Finnish:** each study chooses the language its participants see; the researchers' pages are in English
- **Live and past sessions:** a per-student or per-group timeline of code events, check-ins, signals and hints
- **Export:** one-click CSV/JSON export with pseudonymous IDs, ready for analysis
- **Long-term tracking:** one pseudonymous ID per participant links sessions across weeks and courses

---

## What gets recorded

| Source | Examples | Needs camera? | Default |
| --- | --- | --- | --- |
| Coding events | edits, pauses, runs, compile/runtime errors, test results | No | On |
| Self-reports | emotion check-ins, post-session questionnaires | No | On |
| Collaboration | shared-editor turns, chat messages (group mode) | No | On in group mode |
| Mouse | movement, clicks (lab studies only) | No | **Off** |
| Webcam | eye openness, blinks, gaze and head movement (computed in the browser; no video or images stored) | Yes | **Off** |
| AI support | hints shown, why they were triggered, student ratings | No | Per condition |

All events share one clock, so every source lines up on the same timeline.

---

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    E[Code editor + runner]
    C[Check-ins & questionnaires]
    S[Optional signals: mouse, webcam features]
  end
  E & C & S -->|timestamped event batches| API[API server<br/>Node.js + TypeScript]
  API <--> DB[(MongoDB)]
  API <-->|realtime| RT[Group sessions<br/>shared editor + chat]
  API --> ML[ML service<br/>Python + FastAPI]
  ML -->|state estimate| API
  API --> LLM[AI hint service]
  LLM -->|hint + reason| E
  API --> D[Researcher dashboard<br/>+ export]
```

- **Frontend:** Next.js, React, TypeScript; Monaco editor (the editor inside VS Code)
- **Code runner:** pluggable; Python in the browser via Pyodide first, more languages later
- **API:** Node.js, Express, TypeScript, WebSockets for live group sessions
- **ML service:** Python, FastAPI; models that estimate whether a learner is struggling from task-level events and, in lab studies, webcam and mouse features
- **Database:** MongoDB (EU region)
- **AI hints:** an LLM called only from the server, with the minimum needed context and no raw biometric data

---

## Ethics and the EU AI Act

Tunnelma is a **research instrument**, and it is designed to stay on the right side of the rules:

- **Camera-optional by design.** Everything works without a webcam. Webcam-based signals are off by default and meant only for consented research studies.
- **Non-biometric first.** In real courses, use non-biometric signals only: self-reports and task-level coding events (runs, errors, test results). The EU AI Act prohibits AI that infers emotions from biometric data in education institutions, apart from medical or safety uses, and the European Commission's guidelines count keystroke and movement patterns as biometric too. So mouse capture and typing-rhythm features are lab-only, like the webcam.
- **No video stored.** Webcam features such as blinks and gaze are computed in the browser. Video, images and face landmarks never leave the device.
- **Transparent support.** Every hint shows the reason it appeared. Students can rate or dismiss it.
- **Pseudonymous data.** Exports use pseudonymous IDs, and participants can withdraw and have their data deleted.
- **EU data residency.** Data is stored in the EU.

---

## Roadmap

**Phase 1: Core research tool**

- [x] Programming tasks in Monaco with detailed event logging
- [x] Emotion self-report check-ins (timed and event-triggered)
- [x] Consent flow, camera-optional mode, hint explanations
- [x] Researcher dashboard with session timelines and CSV/JSON export

**Phase 2: Studies over time**

- [x] Study and condition builder (beyond A/B) with participant assignment
- [x] Persistent pseudonymous participant IDs across sessions and courses
- [x] Post-session questionnaires (learning gain, workload, technology acceptance)

**Phase 3: Collaboration**

- [x] Pair/group mode: shared editor, chat, group timeline
- [x] Group-level prompts and collaboration scripts
- [x] Group-level emotion and engagement views on the dashboard

**Phase 4: Adaptive support and optional ML**

- [x] AI-generated hints with an output check, a scripted fallback and every prompt and reply logged
- [x] State estimation from task-level events in courses, and with webcam and mouse features in lab studies
- [x] Webcam and mouse features computed in the browser, with consent, in lab studies only

---

## Getting started

- **To run a study:** the [researcher guide](docs/guide/README.md) covers deploying Tunnelma on a server, setting up a study, running a session in class, the export and analysis.
- **To try it on your computer,** with Git, Docker and Node 24:

  ```sh
  git clone https://github.com/talhanayyar98/tunnelma.git && cd tunnelma
  corepack enable && pnpm install
  docker compose up -d mongo                 # MongoDB on 127.0.0.1:27018
  RESEARCHER_PASSWORD=choose-one pnpm seed   # demo studies and admin@example.org
  pnpm dev                                   # http://localhost:3000
  ```

  Log in at <http://localhost:3000/researcher>, or join a demo study at <http://localhost:3000/join> with the code `TRYME2`. The guide's [trying it on your computer](docs/guide/README.md#trying-it-on-your-computer) says more.

- **To contribute:** [CONTRIBUTING.md](CONTRIBUTING.md). Changes are listed in [CHANGELOG.md](CHANGELOG.md), and [CITATION.cff](CITATION.cff) says how to cite Tunnelma.

---

## Background

Tunnelma builds on earlier work on a multimodal adaptive AI tutor and an open-source browser toolkit for collecting synchronized multimodal study data. It extends that work from individual learners to collaborative programming.

## License

[MIT](LICENSE) © Talha Bin Nayyar
