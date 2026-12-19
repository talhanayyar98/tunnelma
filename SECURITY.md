# Security

Tunnelma stores research data about students. If you find a way to read, change or delete data you should not, to act as someone else, or to stop the service, please report it privately first.

## Reporting a vulnerability

Use GitHub's private reporting: on the repository's **Security** tab, choose **Report a vulnerability**. Please do not open a public issue.

Say what you found, how to reproduce it, which version or commit, and what someone could do with it. You will get an answer within a week. Once a fix is released, the advisory is published with credit to you, unless you prefer otherwise.

If the problem is in a running Tunnelma at a university, such as data you can see but should not, also tell that university: the address is on its privacy notice. Do not download more participant data than you need to show the problem, and delete what you did download.

## Supported versions

Fixes go into the latest release. Update by checking out the new release tag and running the same `docker compose -f deploy/compose.yml up -d --build` (see [deploy/README.md](deploy/README.md)).

## How Tunnelma is protected

[docs/security/threat-model.md](docs/security/threat-model.md) describes what Tunnelma protects, from whom and how, what it leaves to the server's owner, and every API route with who may call it.
