# Researcher guide

This guide takes a research team from an empty server to an analysed export. It assumes you can use a terminal and have run Docker before; it assumes nothing about Tunnelma.

![The study list on the researcher dashboard](images/studies.png)

## The pages

| Page | What it covers |
| --- | --- |
| [Trying it on your computer](#trying-it-on-your-computer) | The demo data, in ten minutes, before anything else |
| [Deploying](deploy.md) | A Linux server with Docker, HTTPS, the first admin account, settings |
| [Setting up a study](study-setup.md) | Tasks, the schedule, conditions, check-ins, questionnaires, consent, opening the study |
| [Running a session](running-a-session.md) | The classroom checklist: before, during and after a session, and what to do when something fails |
| [The export](export.md) | Downloading a study's data, and what each file holds |
| [Analysis](analysis.md) | The sample notebook: a session's timeline and a comparison of conditions |
| [Ethics and data protection](ethics.md) | Where the ethics pack fits in, and what Tunnelma does for you |
| [Backups and upgrades](backups-and-upgrades.md) | Nightly backups, restoring, moving to a new release |
| [Troubleshooting](troubleshooting.md) | Problems people have met, and their fixes |

## The path through a study

1. **Ethics first.** Choose the mode (course or lab), take the questions in the [ethics pack](../ethics/README.md) to your data protection officer, and get the consent text and privacy notice approved.
2. **Deploy** one server for your research team ([deploy.md](deploy.md)). Create the first admin account; everyone else gets theirs from the Accounts page.
3. **Set up the study** ([study-setup.md](study-setup.md)): its tasks and schedule, its conditions, and the approved consent text. Try it yourself with a test code.
4. **Open it and run the sessions** ([running-a-session.md](running-a-session.md)). Follow the class on the Data quality tab while it works.
5. **Export and analyse** ([export.md](export.md), [analysis.md](analysis.md)). Close the study when the last session is over; its data is deleted after the retention period you set.

## Words used in this guide

- **Study:** what you set up and export. It has a mode, a language, a schedule of sessions, one or more conditions and a join code.
- **Course mode / lab mode:** course studies record coding events and self-reports only; lab studies can also record webcam and mouse features, for participants who agree. See [modes.md](../ethics/modes.md).
- **Session:** one sitting of the study's schedule, such as "session 2: three tasks". A participant does each scheduled session once; a session that timed out can be attempted again.
- **Condition:** a version of the study, such as "no hints" or "scripted hints"; each participant is assigned to one.
- **Join code / personal code:** the six-character study code everyone uses to join (such as `TRYME2`), and the eight-character code each participant gets (such as `K7MP-4QXT`), which is the only way back from another browser. Tunnelma never asks for names or email addresses.
- **Participant code:** the short pseudonymous id in exports and on the dashboard, such as `P012`, or `T003` for a test participant.
- **Roles:** an **admin** manages accounts and everything else; a **researcher** sets up and exports studies; a **viewer** can look but not change or export.

## Trying it on your computer

You need Git, Docker and Node 24 with corepack; [uv](https://docs.astral.sh/uv/) too if you want to try state estimation.

```sh
git clone https://github.com/talhanayyar98/tunnelma.git && cd tunnelma
corepack enable && pnpm install
docker compose up -d mongo                    # MongoDB on 127.0.0.1:27018
RESEARCHER_PASSWORD=choose-one pnpm seed      # demo studies and admin@example.org
pnpm dev                                      # http://localhost:3000
pnpm ml:dev                                   # in a second terminal: state estimates (optional)
```

- **As a researcher:** open <http://localhost:3000/researcher> and log in as `admin@example.org` with the password you chose. The demo studies are filled with synthetic participants; every row of theirs is marked `synthetic`.
- **As a student:** open <http://localhost:3000/join> in a private window and enter `TRYME2` (solo tasks), `TEAM22` (pairs; use two private windows) or `CAMERA` (a lab study with webcam features).
- `pnpm seed --reset` puts the demo data back as it was; `pnpm seed --remove` takes it away.

`docker compose up --build` runs the same stack from production images instead, on the same addresses.

## Getting help

- Open an issue on GitHub for bugs and questions. Never attach an export or a screenshot with participant data.
- Security problems go privately, as [SECURITY.md](../../SECURITY.md) says.
