# ADR 0018: Deploying on one server with Docker

- Status: Accepted
- Date: 2026-12-18

## Context

Phase 5 must let a researcher who has never seen the project run Tunnelma for a real course. The development compose file (ADR 0003) binds every port to 127.0.0.1, runs MongoDB without a password and has no HTTPS or backups. Universities in Finland can use CSC's cPouta, or ePouta for sensitive data, or their own Linux servers; most researchers have Docker but no platform team. The data is pseudonymous research data about students, so the server must be hard to get into and easy to recover. Decisions 1 to 5 of the Phase 5 plan.

## Decision

- **One Linux server with Docker**, and a second compose file in `deploy/`: a Caddy proxy, the web app, the API, the ML service, MongoDB and a backup job. The guide covers any such server, with notes for cPouta and ePouta; Kubernetes platforms such as Rahti are not covered.
- **Images are built on the server from a release tag.** Updating is: check out the new tag, run the same `up -d --build`. The API migrates the database when it starts. No image registry to run or trust.
- **Caddy for HTTPS**, with automatic certificates when the server has a public name, or the university's certificate files on an internal network. HSTS on, cookies Secure, no access log (client addresses are personal data).
- **Only the proxy publishes ports.** Internal networks give each service only what it needs: the proxy reaches the web app, the web app the API, the API MongoDB, the ML service and the internet (for a language model); MongoDB and the ML service reach nothing outside.
- **MongoDB with passwords**: an admin user for backups, and the API's own user that may only read and write the `tunnelma` database.
- **Secrets are files** in `deploy/secrets/`, made by `deploy/setup.sh` with random values, readable only by the service's user and mounted as Docker secrets. The API reads `MONGODB_URI_FILE` and the model keys' `_FILE` settings, so no secret shows in `docker inspect`, an image or git.
- **Logs are JSON lines** on stdout, without tokens, cookies, bodies, codes or addresses; Docker keeps 100 MB per service.
- **Nightly backups**: `mongodump`, encrypted with age to a public key, kept 14 days in `deploy/backups/`. The private key is shown once by `setup.sh` and kept off the server. `deploy/restore.sh` decrypts the whole file before it touches the database, then applies the withdrawals and audit entries the database has now but the backup does not.
- **CI deploys the stack** on every push the way the guide does, runs a pair study through the proxy, backs up, removes the database, restores it and checks the data is back.

## Consequences

- One server is a single point of failure. A study survives a lost server through the backups, at the cost of up to a day's data; the guide says to copy backups elsewhere.
- Building on the server needs a few GB of disk and some minutes per update, but nothing outside the server and GitHub.
- Restoring needs the private key: losing it loses every backup. The guide says where to keep it.
- A restore cannot know about withdrawals made after the backup if the database itself was lost; the researcher applies those again by hand.
- Disk encryption, SSH, firewalls and operating system updates stay the server owner's job; the threat model lists them.
