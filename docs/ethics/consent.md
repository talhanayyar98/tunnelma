# Consent text templates

> **Templates, not legal advice.** Your ethics review approves the final text. Fill in everything in [brackets] and leave out the paragraphs that do not apply. The Finnish versions are in [consent.fi.md](consent.fi.md).

## How the consent screen works

When a participant joins, Tunnelma shows, in the study's language:

1. **Your consent text**, written in Markdown on the study's Setup tab. A new study starts with a short example text; replace it with the one your ethics review approved. Once the study is open, every saved change becomes a new version, and `consents.csv` in the export says which version each participant agreed to.
2. **"In short"**, a box Tunnelma adds itself: what is recorded and what never is, the same list participants see later under "What's being recorded". Group studies add the lines on shared code, chat and withdrawal, and studies with generated hints add what is sent to the language model.
3. **In lab studies,** a separate, optional checkbox for each signal the study records: webcam features and mouse features. Nothing is ticked in advance. Participants who leave one unticked take part without it.
4. **"I have read the text above and agree to take part."** The participant must tick it to join. They can save a copy of the text.

So your text does not need to repeat the "In short" lists word for word, but it must not contradict them. Link to the privacy notice ([privacy-notice.md](privacy-notice.md)) for the details.

Keep it short: most participants read the first few lines. Say what the study is about, what taking part involves, that it is voluntary and has no effect on grades, how to withdraw, and whom to contact.

## A course study

For a study in a real course: `course` mode, no webcam or mouse.

```markdown
## About this study

You are invited to take part in a study by [research group, university] about [how students feel while they learn to program]. Taking part means solving [number] short programming tasks in your browser, in [number] sessions of about [minutes] minutes, and now and then answering a one-click question about how you feel. [There is a short questionnaire before and after each session.]

## What is recorded

Your code as you write it and when you run it, the results of your runs, your answers to the check-ins and questionnaires, and when this tab is hidden or offline. The box below lists everything. You take part under a code, such as P012: we never ask for your name, email or student number.

## Voluntary, and no effect on your grades

Taking part is voluntary. [Your teacher will not see who took part, or anything you did.] Whether you take part, stop or withdraw has no effect on your grades or your studies. [If you do not take part, you can do the same tasks as course work by [alternative].]

You can stop at any time. To have your data deleted, choose "Withdraw from the study" on your progress page or under "What's being recorded".

## More information

How your data is used, stored and protected, and your rights, are in the [privacy notice](https://[link]). Questions: [name, email address].
```

## A lab study

For a study in a lab: `lab` mode, with the webcam and mouse features the study turns on. Each participant also chooses each signal with its own checkbox.

```markdown
## About this study

You are invited to take part in a study by [research group, university] about [how emotions and attention change while people program]. The session takes about [minutes] minutes in [room]. You solve short programming tasks on this computer and now and then answer a one-click question about how you feel. [You receive [compensation] for taking part.]

## What is recorded

Your code as you write it and when you run it, the results of your runs, your answers to the check-ins and questionnaires, and when this tab is hidden or offline. The box below lists everything. You take part under a code, such as P012: we never ask for your name, email or student number.

## Webcam and mouse (optional)

If you agree below, [the webcam / the webcam and the mouse] [is / are] also used:

- **Webcam:** your browser computes numbers from the camera image, such as where your head points, how open your eyes are and how often you blink, every five seconds. Only these numbers are sent. The video itself never leaves this computer and is never stored.
- **Mouse:** numbers describing how the mouse moved, such as distance, speed and clicks, every five seconds. Not the movements themselves.

You can take part without either: leave the box unticked. [The researcher can turn off the camera at any time if you ask.]

## Voluntary

Taking part is voluntary, and you can stop at any time without giving a reason. To have your data deleted, choose "Withdraw from the study" under "What's being recorded", or ask the researcher. [Stopping does not affect your compensation.]

## More information

How your data is used, stored and protected, and your rights, are in the [privacy notice](https://[link]). Questions: [name, email address].
```

## Optional paragraphs

Add these where they apply.

**Group work** (conditions with groups). Tunnelma adds the lines on shared code, chat and withdrawal to "In short"; say what the work is like:

```markdown
## Working in a group

In some sessions you work with [one or two] other students on the same code at the same time, and you can chat with them. Your group sees what you type and your messages. Your messages are stored as you write them, so please leave out names and contact details. If you withdraw, your own edits, runs and messages are deleted, but the code your group wrote together stays, as it is also the others' work.
```

**Hints written by AI** (conditions with generated hints). The Setup tab offers this paragraph with your provider's name filled in; use that one. It reads:

```markdown
## Hints written by AI

Some participants get hints written by an AI language model. Each such hint is marked "Written by AI". To write hints, the task, your code and your last error are sent to [provider]. Nothing that identifies you is sent.
```

**State estimation** (studies that choose a model on the Setup tab):

```markdown
## Estimates used to time hints

While you work, a statistical model estimates once a minute whether you might be stuck or frustrated, from your runs, errors, test results, when you edit and your check-in answers[, and in this lab study from the webcam and mouse numbers]. The estimates are used only to decide when to offer a hint, and every such hint says why it appeared. They are never shown to you, to your teacher, or used to assess you.
```

**Course data combined with other data** (only if you do this, and your ethics review allows it):

```markdown
## Combining with course data

With your permission, we combine your data in this study with [your course grade / your exam result] to study [purpose]. [Who] links them, using [how], and then removes [the link]. You can take part without allowing this: [how to say no].
```
