# Troubleshooting

Commands run in the repository folder on the server; `dc` below stands for `sudo docker compose -f deploy/compose.yml`.

## First, look

```sh
dc ps                                   # every service up, all but the backup job healthy
curl -s https://<server>/api/health     # {"status":"ok","database":"up",…}
dc logs --since 30m api | tail -50      # the API's log, one JSON object per line
dc logs --since 30m proxy web mongo ml
df -h . && free -m                      # disk and memory
```

## Installing and starting

| Problem | Cause and fix |
| --- | --- |
| `setup: run with sudo` | The secret files are handed to the users the containers run as, which needs root on Linux. |
| `port is already allocated` when starting | Another web server uses 80 or 443. Stop it, or set `TUNNELMA_HTTP_PORT` and `TUNNELMA_HTTPS_PORT` (automatic certificates then cannot work). |
| The proxy log says it cannot get a certificate | The name does not point to this server yet, or port 80 or 443 is closed to the internet. Check with `dig <name>` and from outside. Inside a closed network use the university's certificate (`--tls files`). |
| Browsers warn about the certificate | `TUNNELMA_TLS=internal` is for testing. Set an email address or certificate files in `deploy/.env` and run `dc up -d`. |
| The API restarts again and again | `dc logs api` names the problem; usually a setting in `deploy/.env` or a missing secret file. Running `deploy/setup.sh` again creates missing files and keeps the rest. |
| The build stops with "no space left on device" | `sudo docker builder prune` and `sudo docker image prune`, then build again. |

## Researchers

| Problem | Cause and fix |
| --- | --- |
| "Too many attempts" at login | 10 wrong passwords for one email from one address lock it for 15 minutes. Wait, or ask an admin to reset the password. |
| Forgot the password | An admin resets it on the **Accounts** page and passes on the one-time password. If no admin can log in, create a new admin with `create-researcher` (see [deploy.md](deploy.md#the-first-account)) and reset the old account from it. |
| Every page sends you to the account page | A new or reset password must be changed first. |
| A field cannot be changed | The mode can change only in a draft; the language, the lab signals and the task versions are fixed when the study opens. Make a new study if they must differ. |
| "Too many requests" when exporting | 10 exports per researcher in 10 minutes. Wait a few minutes. |

## Participants

| Problem | Cause and fix |
| --- | --- |
| The join code is refused | The study is not **active**, the code was replaced with **New code**, or the conditions are chosen in advance (participants need personal codes then). Letters and digits that look alike (0 and O, 1 and I) are never used in codes. |
| "Too many wrong codes" | 100 wrong codes from one address in 5 minutes. A class behind one address only reaches it if many students mistype; wait 5 minutes. |
| "Not open yet" | The session has an opening time on the Schedule tab, or a minimum gap after the previous session. |
| "Python could not start in this browser" | Reload. If it persists, the browser blocks WebAssembly (some school-managed browsers do): use another browser. |
| The camera does not start (lab studies) | The browser or the operating system denies the camera: the page says which and how to allow it. The participant can also go on without it; the Data quality tab then shows "Signals missing". |
| Tasks take long to appear the first time | The browser is downloading Python (about 7 MB). The second time it comes from the browser's cache. |
| A pair never forms | The partners must be in the same condition and session, at the same time. Teams made in advance wait for their own team. After the wait limit a participant may start alone. |

## Data quality flags

The **Data quality** tab flags sessions; the export has the same numbers per session.

| Flag | What it means | What to do |
| --- | --- | --- |
| Events lost | Fewer than 99 % of the numbered events arrived | Usually a browser closed while offline. Note it in the analysis; the events that arrived are complete. |
| Events refused | The server refused some events | `rejectedEvents` in `sessions.csv` counts them. It should not happen; please report it with the session's browser and the study's mode. |
| Long silence | No events for a long time while the page was visible and online | A frozen computer, or a student who stopped working. |
| Unstable clock, No clock sync | The device's clock jumped, or never synchronised | Use `serverTs` and `clientMono` for that session rather than `clientTs`. |
| Late uploads | Events arrived long after they happened | The network was down for a while; the events are complete. |
| Started alone | A group condition, but no group formed in time | Decide in the analysis whether these sessions count. |
| Signals missing | A lab signal the participant agreed to covers too little of the session | The camera did not start or was blocked. |

## Generated hints and state estimates

| Problem | Cause and fix |
| --- | --- |
| Hints in an LLM condition are scripted, with `fallback` = `not_configured` | No model key on the server ([deploy.md](deploy.md#generated-hints)). |
| `fallback` = `timeout`, `error` or `budget` | The model was slow or failing, or the study used up its token budget (Setup tab, Generated hints). The **Model usage** panel shows the use per day. |
| `fallback` = `rejected` | The reply failed Tunnelma's output check (for example, it contained the solution); a scripted hint was given instead. |
| State estimates are `unknown` | The ML service did not answer (`dc logs ml`), or in a lab study a signal was missing for the last minute (`error` = `no_signals`). |

## Still stuck

Open an issue on GitHub with what you did, what you expected, and the relevant log lines. Never attach exports, screenshots with participant data, or anything from `deploy/secrets/`.
