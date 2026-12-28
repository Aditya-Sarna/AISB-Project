# Study server

Brings together what each participant sends from all their apps, and shows it per person. One small program, one database file, no dependencies.

## Before you put real data on it
- Prompts can hold passwords, health details and other people's information. Decide who gets the study password, where the server stands (country), and when the data is deleted, and check that the signed agreement says the same.
- Erasing someone removes them at once from the database, and from the daily backups within a week.

## Settings
| Name | What it is |
|---|---|
| `ADMIN_KEY` | The researchers' password, at least 16 characters |
| `SIGNUP_KEY` | What participants need to sign up, at least 8 characters |
| `DATA_KEY` | Encrypts prompts, names and addresses: `openssl rand -hex 32`. **Keep a copy somewhere else: without it the data can't be read any more.** |
| `DATA_DIR` | Where the database goes. It has to be a disk that survives restarts |
| `TRUST_PROXY` | `1` if a host's proxy is in front of it (almost always), so that limits count per visitor |
| `PORT` | 8787 by default |

## The easy way
[START HERE.md](START%20HERE.md) puts it on Google Cloud's free server with one script. On any other Debian or Ubuntu server with its own address: `sudo bash central/install.sh your-address`.

## Run it yourself
Any host that runs a Docker image, gives it a permanent disk and https will do. One copy only: the database is a file.

```bash
docker build -f central/Dockerfile -t sovereign-study .
```

To try it on this computer (Node 24, or 22.13 and later):

```bash
ADMIN_KEY=change-this-password SIGNUP_KEY=study-key-1 DATA_KEY=$(openssl rand -hex 32) DATA_DIR=/tmp/study INSECURE_COOKIES=1 HOST=127.0.0.1 npm run study
```

Then open http://127.0.0.1:8787/admin. Participants sign up at `/signup`.

## Then
1. Build the packages with its address: `PILOT_SERVER=https://your-address npm run build`. The installer is `dist/release/sovereign-setup-*.zip`.
2. Send participants that zip, the sign-up address and the study key.
3. On `/admin`, check that each person's platforms show up. "Last sent" under Devices tells you who has stopped sending.
