# Running a session

A checklist for a class or a lab session, and what to do when something goes wrong. Print it, or keep it open on the teacher's computer.

## Before the first session

- [ ] The study is set up ([study-setup.md](study-setup.md)) with the approved consent text, and its status is **active**.
- [ ] **A rehearsal on the real server**, from a computer like the students' and on the same network: join with a test code, do a whole session (in a group condition, with two computers), and download the export. Test participants are left out of analyses.
- [ ] **Browsers.** A current Chrome, Edge, Firefox or Safari, on a laptop or desktop computer: the code editor is not made for phones. Lab studies with webcam features need a camera and the browser's permission to use it.
- [ ] **The network.** The first task page downloads Python into the browser (about 7 MB, kept for next time): 700 MB for a class of 100. If a whole class opens it at once on a weak wireless network, ask the students to open the join page a few minutes early, or test the room's network first. After that a student sends about 15 KB a minute.
- [ ] **The codes.** Have the join code or link ready to show (Setup tab: **Copy code**, **Copy link**). If you made personal codes in advance, print one slip per participant.
- [ ] **The server.** A backup from the night before exists in `deploy/backups/` ([backups-and-upgrades.md](backups-and-upgrades.md)), and the server is not about to update itself.
- [ ] **Generated hints:** a hint tried with **Try a hint** works today, and you know where **Pause generated hints** is.

## What students do

1. Open the link, or the join page and type the code. Upper or lower case does not matter.
2. Read the consent text and agree, choosing which optional signals to share in lab studies. Nobody is asked for a name or email address.
3. **Save the personal code** shown next (`K7MP-4QXT`): it is the only way back from another browser. Tell students to copy it somewhere they keep, such as their own notes.
4. Start the session. In a group condition they wait in the waiting room until a partner arrives, then share one editor, with chat beside the task.
5. Solve the tasks: **Run** runs the code and the hidden tests in the browser. Check-ins and hints appear now and then; each hint says why it appeared.
6. **Finish**, answer the questionnaire if there is one, and see the thank-you page, with the next session and their participant code (`P012`) for questions about their data later.

![What a student sees during a task](images/student-task.png)

What to tell them, in your own words:

> This is a research study, and taking part is voluntary. You won't be asked for your name. Save the personal code you get: you need it if you switch computers or come back next week. Work as you normally would; the check-ins are short and you can dismiss them. You can withdraw at any time from the study page.

## During the session

- The study's **Data quality** tab shows who is working now (**Active now**), who is in the waiting room, and flags sessions with lost or refused events, long silences, unreliable clocks or missing signals.
- **Sessions** and **Groups** show each session's timeline as it happens.
- **Active now** refreshes every 10 seconds; reload the other pages to see the newest events.

![The Data quality tab during a session](images/data-quality.png)

## When something goes wrong

| What happens | What to do |
| --- | --- |
| A student closed the tab or the browser crashed | Open the link again in the same browser: the session continues where it was. |
| A student moved to another computer | Join page, **I have a personal code**, enter it. The session continues where it was. |
| A student lost their personal code | It cannot be recovered: only a hash of it is stored. In the same browser they are still remembered; otherwise they can join again with the join code and become a new participant. Note both participant codes if you want to link them later. |
| "This session is already open in another tab" | Close the other tab, or reload this one after closing it. |
| "Python could not start in this browser" | Reload the page. If it happens again, try another browser; old browsers and some school-managed ones block WebAssembly. |
| The wireless network dropped | Students can keep working: their events wait in the browser and are sent when the connection is back. Group work needs the connection; the shared editor catches up when it returns. |
| A partner left a pair | The other student keeps working on the shared task; the partner shows as not connected and can come back from their own browser. |
| Nobody else arrived in a group condition | After the wait you set, the student may start alone; their session is marked `startedAlone`. |
| The language model gives odd hints | **Pause generated hints** on the Setup tab: scripted hints are given from then on, and the export records why. |
| Something else is wrong for everyone | Check `https://<server>/api/health` and the logs ([troubleshooting.md](troubleshooting.md)). Students' work stays in their browsers for a while; ask them not to close the tab. |
| A student wants to stop taking part | They can withdraw on the study page; their sessions and events are deleted within ten minutes. A researcher can also withdraw a participant on the Participants tab. |

Sessions nobody finished end by themselves after `SESSION_TIMEOUT_MINUTES` (120 by default) without events, with reason `timeout`; the student can start that session again next time.

## After the session

- [ ] Look at the **Data quality** tab for flagged sessions, and note anything unusual that happened in the room (a network outage, a fire alarm): the export cannot know.
- [ ] Download the export if you want a copy of the day ([export.md](export.md)); it is safe to export again later.
- [ ] After the last session of the study, set the status to **closed**.
