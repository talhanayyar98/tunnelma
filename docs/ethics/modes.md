# Course mode and lab mode

For an ethics board, a data protection officer or anyone reviewing a study run with Tunnelma, without the code. Each study is in one of two modes, chosen when it is made; it can change while the study is a draft and is fixed once the study opens. The technical details are in [biometrics.md](biometrics.md).

> This describes how Tunnelma is built. It helps with ethics review; it does not replace it or legal advice.

## In short

|  | Course mode | Lab mode |
| --- | --- | --- |
| **For** | Studies inside a real course, where students work on their own computers | Studies in a lab or a controlled setting, with consenting volunteers |
| **Records** | Coding activity, check-ins, questionnaires, hints, tab visibility, and, if used, group work and generated hints | The same, plus webcam features and mouse features if the study turns them on and each participant agrees to each |
| **Never records** | Video, audio or screen recordings; anything outside the study's tab; the timing of individual keystrokes; webcam or mouse data of any kind | Video, audio or screen recordings; anything outside the study's tab; the timing of individual keystrokes |
| **May infer** (only if the researcher turns it on) | Whether a student may be stuck, from task-level activity only: runs, errors, test results, minutes with edits, time away from the tab, hints and check-in answers | The same, plus the last minute of webcam and mouse features |
| **Used for** | Deciding when to offer a hint | Deciding when to offer a hint |

## Why two modes

The study is about emotions while programming. Inferring emotions from biometric data (such as a face or the way someone moves) is where the law draws a line in education: the EU AI Act prohibits AI systems that infer the emotions of people in educational institutions, apart from medical or safety reasons. Tunnelma therefore separates two situations:

- **In a real course**, students depend on their teachers and grades. Course mode keeps every biometric signal out, in the browser and on the server, so a study in a course cannot collect one even by mistake: the webcam and mouse code is not even loaded, and the server refuses webcam and mouse data for course studies.
- **In a lab**, volunteers come to take part in research and can choose more freely. Lab mode allows webcam and mouse features, but only those the study turns on and only for participants who tick a separate box for each.

Whether a particular lab study counts as research outside the AI Act's prohibition, and what the review needs to see, is for your data protection officer and ethics board (question 3 in [biometrics.md](biometrics.md#questions-for-the-data-protection-officer)).

## What "inference" means here

Tunnelma does two things that could be called inference. Both are off or limited by default, and both only decide **when to offer a hint**:

1. **Support rules** offer a hint after, for example, three failed runs in two minutes, 90 seconds without editing after a failed run, or a check-in answer of "frustrated" or "confused". These are simple, readable rules about the task, not about the person. Every hint shows the rule that triggered it ("Why am I seeing this? 3 failed runs in 2 min.").
2. **State estimation** (off unless the researcher chooses a model): once a minute a statistical model estimates whether the student may be stuck or frustrated. In course mode it may only use task-level activity, and five automatic tests fail if a keystroke-timing, mouse or webcam feature could reach a course model. A support rule can use the estimate to offer a hint, and that hint says an estimate prompted it.

Estimates are stored for the researchers. They are **never shown to students or teachers** and never used for grading. The models that come with Tunnelma were trained on made-up data and are labelled as such: they show that the pipeline works, not that they estimate real students well. Whether such estimates are acceptable in a real course is question 7 for the data protection officer.

The participants' own check-in answers ("How are you feeling right now?") are what they choose to say about themselves; they can close the card without answering.

## What stays the same in both modes

- **Pseudonymous participation:** participants join with a study code and never give a name, email or student number. They get a personal code to come back with; only a scrambled form of it is stored.
- **Consent first:** nothing is recorded before the participant agrees to the study's consent text, and the exact version they agreed to is stored.
- **Transparency:** "What's being recorded" is one click away in every session, every hint says why it appeared, and hints written by a language model say "Written by AI".
- **Withdrawal:** one button deletes the participant's data within 10 minutes.
- **No raw video** ever leaves the browser, in either mode.

## Webcam and mouse features in lab mode

| Signal | What is computed, in the participant's browser | What is sent, every 5 seconds | Never |
| --- | --- | --- | --- |
| Webcam | Face landmarks, by Google's MediaPipe running on the participant's computer, with its network access blocked | Summaries: the share of frames with a face, head rotation and movement, eye openness, blinks, iris position and its spread, image brightness and frame rate; facial-expression scores only if the researcher turns them on | Images or video in any form, or the landmarks themselves |
| Mouse | Pointer positions and clicks | Distance, speed, clicks, idle time, and time over the task text, the editor and the output | The pointer's path |

The camera check before the tasks shows the participant their own picture, in their browser only, and whether a face is found. A participant can continue without the camera.
