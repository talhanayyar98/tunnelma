# Summary for a data protection impact assessment

Material for the data protection impact assessment (DPIA) of a study run with Tunnelma: the processing, why it is needed, the risks to participants and what limits them, and what is left for you and the data protection officer. It follows the structure of Article 35(7) of the GDPR. Use your university's own DPIA form; copy from here what applies.

> This describes how Tunnelma is built. It supports a DPIA; it is not one, and it is not legal advice. The likelihood and severity of each risk depend on your study, so they are left for you to assess.

Whether a DPIA is required is for the data protection officer. Things that point towards one: the participants are students, who depend on their teachers; the data includes how they feel; a study may estimate states with a model, or record webcam features.

## 1. The processing

|  |  |
| --- | --- |
| **Purpose** | [The research question.] Tunnelma records how participants work on programming tasks and how they say they feel, to study [emotions in programming, the effect of support, …]. |
| **Participants** | [Number] [students of course X / volunteers], aged [range]. [Whether minors can take part.] |
| **Data** | Coding activity, runs and test results, check-in and questionnaire answers, hints, tab visibility, browser details; if used: group work and chat, requests to a language model, state estimates, and in lab studies webcam and mouse features. Never names, contact details, student numbers, IP addresses, video, audio or keystroke timing. Details: [modes.md](modes.md), the [data dictionary](../DATA_DICTIONARY.md). |
| **Where** | A server run by [the university / CSC (cPouta or ePouta) / other], in [country]; encrypted backups on [the same server, copied to …]; downloaded exports on [storage]. |
| **Recipients** | The research team, through personal accounts with roles. [The language model provider: Google (Gemini API) or a model at the university.] [Others.] |
| **How long** | Deleted [number] days after the study closes, or within 10 minutes of a withdrawal; up to 14 more days in backups. [Exports and archiving.] |
| **Legal basis** | [Public interest scientific research (GDPR 6(1)(e), Data Protection Act 4 §) / consent (6(1)(a))], with consent to take part as research ethics require. |

## 2. Necessity and proportionality

- **Only what the research question needs.** Tunnelma records task-level activity and self-reports by default. Webcam and mouse features exist only in lab mode, only if the study turns them on, and only for participants who agree to each. Typing rhythm is never captured. [Say why each optional part your study uses is needed.]
- **No direct identifiers.** Participants join with a study code. Their personal code for coming back is stored only as a hash, so the research team cannot look it up; the participant token is stored only as a hash too.
- **Minimal to third parties.** A language model gets the task, the code and the last error, never ids, check-in answers, estimates or chat; a test checks this on every change.
- **Informed participants.** The consent screen and the "What's being recorded" panel use one shared list of what is and is not recorded; every hint says why it appeared, and generated ones say "Written by AI". The exact consent text version each participant agreed to is stored.
- **Rights in one click.** Withdrawal deletes the participant's data within 10 minutes. Other requests go to the research team with the participant's code.
- **Limited in time.** The retention period deletes a closed study's data automatically.

## 3. Risks to participants and what limits them

| Risk | What Tunnelma does | What remains for you |
| --- | --- | --- |
| **Feeling pressed to take part,** or fearing that it affects grades, in a study within a course | Joining needs a study code and consent; nothing ties the data to a name. The consent template says it has no effect on grades. | Keep teachers away from the data, or say exactly what they see. Offer the same tasks to those who do not take part. Do not let the teacher grade the study's work. |
| **Being recognised** from pseudonymous data: by what someone writes in code or chat, by a teacher who handed out personal codes, or because a class is small | No names, emails, student numbers or addresses; codes are hashed; participants are asked to keep names out of chat. | Destroy code lists when they are no longer needed. Review code and chat for personal details before sharing. Keep group sizes in mind when reporting. |
| **Inferences about emotions,** which the EU AI Act prohibits for AI systems in education apart from medical or safety reasons | Course mode refuses every biometric signal, in the browser and on the server. State estimation is off by default, uses only task-level activity in course mode (five tests guard it), only times hints, and is never shown to students or teachers. The shipped models are labelled synthetic. | Decide with the data protection officer whether estimation may be used in a course (question 7 in [biometrics.md](biometrics.md)). |
| **Webcam features** (lab mode) could identify a person or reveal more than intended | Frames are analysed in the browser and never leave it; only summaries every 5 s are sent; facial-expression scores are off unless turned on; each participant agrees separately and can take part without the camera. | Justify each feature in the ethics review (question 3). |
| **Code sent to a language model provider,** possibly outside the EU/EEA | Only the task, code and last error are sent; the consent screen says so; requests and replies are stored for review; hints can be paused. A model at the university is supported. | Choose the provider, check its current terms and use a paid key; record the transfer and its safeguard (question 8 in [generated-hints.md](generated-hints.md)). |
| **A hint that gives the solution away,** or is wrong or off-topic | Generated hints pass an output check against code and the reference solution, and fall back to scripted hints. Researchers can try hints before a study. | Review hints before and during the study, in the export's `hints.csv`. |
| **Someone reaching the data** without permission: guessed passwords, a stolen laptop, a vulnerable dependency, a copied backup | HTTPS, personal accounts with roles, rate limits on logins and joins, an activity log of every view and export, internal networks for the database, encrypted backups with the key off the server, dependency scans on every change. See the [threat model](../security/threat-model.md). | Keep the server updated and its administrators few; deactivate accounts of people who leave; keep the backup key safe; protect downloaded exports. |
| **Losing the data,** for example a broken server | Nightly encrypted backups, kept 14 days, with a restore tested on every change. | Copy backups off the server. |
| **Data kept longer than promised** | The retention period deletes a closed study's data, with a warning 14 days before; withdrawals are deleted within 10 minutes. | Set the retention period; delete downloaded exports on time; remember that backups keep data 14 more days. |
| **Group work:** others see what a member types and writes; a member who withdraws leaves the shared code behind | Members see only colour names; the consent screen and the withdrawal dialog say that the shared code stays (question 6 in [biometrics.md](biometrics.md)). | Say it in the consent text. |

## 4. What remains

- **Questions for the data protection officer,** eight in all, are listed in [biometrics.md](biometrics.md#questions-for-the-data-protection-officer); they cover per-second edits, pauses, lab studies, retention, turn-taking, withdrawal in groups, state estimation and language model providers.
- **Things Tunnelma cannot control:** exports once downloaded, the server and its administrators, the language model provider's handling of requests, and what participants choose to type.
- **Residual risk:** [your assessment after the measures above].

Prepared by [name], [date]. Reviewed by the data protection officer [name], [date]: [outcome].
