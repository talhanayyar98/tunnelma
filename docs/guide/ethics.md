# Ethics and data protection

Tunnelma is built so that a study can be pseudonymous and transparent, but whether a particular study is lawful and ethical is decided by your ethics review and your data protection officer, not by the software. The [privacy and ethics pack](../ethics/README.md) has the templates and explanations for that review; start with its "Where to start" list.

## What Tunnelma does for you

- **No names or emails.** Participants join with a study code and get a personal code; exports use pseudonymous ids. Researchers cannot look a participant up by who they are, so keep any list that links codes to people (for example, slips handed out in class) separate and secure, or do not keep one.
- **Consent before anything is recorded**, with the exact text version stored with each consent. Optional signals (webcam features, mouse) are separate choices.
- **Course and lab mode.** In course mode the browser never loads the webcam and mouse code and the API refuses such events. [modes.md](../ethics/modes.md) explains the difference for an ethics board, and [biometrics.md](../ethics/biometrics.md) the rule behind it.
- **No video or images** leave the browser, in any mode.
- **Transparent support.** Every hint and prompt says why it appeared, and the export records each trigger. Generated hints send the model only what [generated-hints.md](../ethics/generated-hints.md) lists: the task and the code, never ids, codes, check-in answers or chat. Students can still type personal details into their code, which is sent as written.
- **Withdrawal** at any time from the study page, without giving a reason; the participant's sessions and events are deleted within ten minutes. Backups keep them until those expire (14 days by default), which the privacy notice template says.
- **Retention:** each study deletes its participant data a set number of days after it closes.
- **An audit log** of what researchers did, viewing and exporting included, on each study's Activity tab and the Activity page.

## What stays your job

- Approval from your ethics review and data protection officer, and a privacy notice for participants.
- Choosing the mode, the signals and the conditions with your data protection officer, especially for anything in lab mode.
- Where the server runs ([deploy.md](deploy.md#where-to-run-it)), and where exports are stored.
- Telling students that taking part is voluntary and that not taking part has no effect on their grade, and offering an equivalent task to those who decline.
- Using only validated translations of questionnaires.
- The [accessibility statement](../accessibility/statement.md), if your university publishes the service.
