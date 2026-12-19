# Deploying Tunnelma

Tunnelma runs on one Linux server with Docker: a Caddy proxy for HTTPS, the web app, the API, the ML service, MongoDB and a nightly backup job. Only the proxy is reachable from outside, on ports 80 and 443. The design and its trade-offs are in [ADR 0018](../adr/0018-deployment.md).

One deployment serves one research team: every account on it can see every study on it, as its role allows.

## What you need

- **A Linux server** with Docker Engine and the Compose plugin (`docker compose version` works). Ubuntu 24.04 LTS is what CI tests on. For classes of up to 200 students, 2 virtual CPUs and 4 GB of memory are plenty: in the [scale test](../scale-test.md) a class of 200 used about one core in all. Give it at least 40 GB of disk, for the images, their builds and the backups; the data itself grows by about 7.5 KB per student-minute.
- **A name for it** that people can open, such as `tunnelma.uni.fi`, pointing to the server.
- **A certificate:** automatic from Let's Encrypt if the name is public and ports 80 and 443 are open to the internet, or your university's certificate and key on an internal network.
- **Somewhere else for backups**, such as your university's backup service, and a password manager or a second computer for the backup key.
- **Git**, to fetch the release.

### Where to run it

Which kind of server a study may use is for you and your data protection officer; [biometrics.md](../ethics/biometrics.md) lists the questions to ask.

- **A university server.** Often the simplest: inside the university's network, its backups and its certificate. Ask IT for a virtual machine with Docker, a name and ports 80 and 443 open to where the students are.
- **CSC cPouta** (Finland). An infrastructure cloud in CSC's data centre; you manage the virtual machine. Open ports 80 and 443 (and SSH only from your own address) in the security group, and attach a floating IP for the name to point to.
- **CSC ePouta** (Finland). CSC's cloud for sensitive data: machines sit inside the university's own network, with no public address. CSC recommends it when personal data needs strong protection; access needs an application and takes some weeks. Use the university's certificate (`--tls files`), since Let's Encrypt cannot reach the server.

Kubernetes platforms such as CSC's Rahti are not covered.

## Install

On the server, as a user who may use `sudo`:

```sh
git clone https://github.com/talhanayyar98/tunnelma.git && cd tunnelma
git checkout v1.0.0                                   # the newest release tag
sudo deploy/setup.sh
```

`setup.sh` asks three things and writes `deploy/.env` and `deploy/secrets/`:

1. **The server's name**, such as `tunnelma.uni.fi`.
2. **Certificates:** `auto` (Let's Encrypt; it asks for an email address for certificate notices), `files` (your certificate with its chain, and its key; they are copied to `deploy/certs/`) or `internal` (a test certificate browsers warn about, for trying it out).
3. **The backup key:** paste an [age](https://age-encryption.org) public key (`age1…`) if you have one, or press Enter to make a key pair. **The private key is shown once: save it now**, off the server. Without it nobody, including you, can read the backups.

It also makes random passwords for MongoDB and empty files for model keys. It can be run again at any time and keeps what exists; to change a setting later, edit `deploy/.env`.

The same answers as options, for scripts:

```sh
sudo deploy/setup.sh --host tunnelma.uni.fi --tls auto --email you@uni.fi --backup-key age1...
sudo deploy/setup.sh --host tunnelma.uni.fi --tls files --cert fullchain.pem --key privkey.pem
```

Then build and start it (the first build takes several minutes):

```sh
sudo docker compose -f deploy/compose.yml up -d --build
sudo docker compose -f deploy/compose.yml ps         # after a minute: all "healthy", the backup job "running"
```

## The first account

```sh
sudo docker compose -f deploy/compose.yml exec api node dist/create-researcher.cjs \
  --email you@uni.fi --name "Your name" --role admin
```

It prints a one-time password. Open `https://<your server>/researcher`, log in, and choose your own password when asked. Add everyone else on the **Accounts** page: each gets a one-time password to pass on, and chooses their own at first login.

![The Accounts page](images/accounts.png)

## Check it works

- `https://<your server>/` shows the start page, and `https://<your server>/api/health` answers `{"status":"ok","database":"up",…}`.
- Make a test study, join it with a test code from its Participants page, solve a task, and download the export ([running-a-session.md](running-a-session.md#before-the-first-session) has a full rehearsal).
- From a computer outside the server, only ports 80 and 443 (and SSH) answer.

## Settings

Settings live in `deploy/.env`; [deploy/env.example](../../deploy/env.example) describes each. After a change run `sudo docker compose -f deploy/compose.yml up -d` again.

| Setting | Default | What it does |
| --- | --- | --- |
| `TUNNELMA_HOST` | (set by `setup.sh`) | The server's name |
| `TUNNELMA_TLS` | (set by `setup.sh`) | An email address for automatic certificates, the certificate files, or `internal` |
| `TUNNELMA_HTTP_PORT`, `TUNNELMA_HTTPS_PORT` | 80, 443 | Other ports, if these are taken (automatic certificates need 80 and 443) |
| `BACKUP_AGE_RECIPIENT` | (set by `setup.sh`) | The public key backups are encrypted to |
| `BACKUP_TIME`, `BACKUP_KEEP_DAYS` | 02:00 UTC, 14 | When the nightly backup runs and how long backups are kept |
| `LOGIN_HOURS` | 12 | How long a researcher stays logged in |
| `SESSION_TIMEOUT_MINUTES` | 120 | A session with no events for this long is ended with reason `timeout` |

Passwords and keys are never in `.env`: they are files in `deploy/secrets/`, readable only by the service that needs them.

### Generated hints

Conditions with generated hints need a language model. Put a Gemini API key in `deploy/secrets/gemini_api_key`, or a key for an OpenAI-compatible server (such as a university's own) in `deploy/secrets/openai_compat_api_key` with its address in `OPENAI_COMPAT_BASE_URL`, then run `up -d` again. An empty file means that provider is off; conditions that ask for generated hints then give scripted ones, and the export says why. What is sent to the model is in [generated-hints.md](../ethics/generated-hints.md).

## Logs

```sh
sudo docker compose -f deploy/compose.yml logs --since 1h api     # one JSON object per line
sudo docker compose -f deploy/compose.yml logs -f proxy web       # follow the proxy and web app
```

Logs never hold tokens, cookies, request bodies, codes or client addresses. Docker keeps at most 100 MB per service.

## What stays your job

Tunnelma looks after its own containers. The server's owner looks after the rest; the [threat model](../security/threat-model.md) lists it:

- operating system and Docker updates (unattended security updates are a good idea);
- SSH with keys only, and a firewall that leaves only 80, 443 and SSH open;
- disk encryption, if your data protection officer asks for it;
- copying `deploy/backups/` off the server ([backups-and-upgrades.md](backups-and-upgrades.md)).

## Trying the production stack on your own computer

```sh
deploy/setup.sh --host localhost --tls internal       # no sudo needed on macOS or Windows
docker compose -f deploy/compose.yml up -d --build
```

Browsers warn about the internal certificate; that is expected. On Docker Desktop, give Docker at least 4 GB of memory.
