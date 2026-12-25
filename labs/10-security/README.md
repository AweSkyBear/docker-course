# Lab 10 · Harden a container

## 1. Goal

Take a Compose stack that works but gives an attacker the host, and fix it step by step until an audit script
has no findings. Then attack your own result and watch each attempt fail.

## 2. Prerequisites

- Docker with Compose v2
- Node 24 for `audit.mjs` and `check.mjs`, or run the audit in a container (see below)
- Free port 8080, or set `WEB_PORT`

> `compose.insecure.yaml` mounts the Docker socket into a container with a deliberate file-reading bug. It
> listens on `127.0.0.1` only. Stop it when you are done, and never use it as a template.

## 3. Run it

```bash
docker compose -f compose.insecure.yaml up -d --build
node audit.mjs dc-10-insecure-web-1 dc-10-insecure-cache-1     # many findings
docker compose -f compose.insecure.yaml down

docker compose up -d --build --wait
node audit.mjs dc-10-security-web-1 dc-10-security-cache-1     # No findings
```

Without Node on your machine (from this folder, bash or PowerShell):

```bash
docker inspect dc-10-security-web-1 | docker run --rm -i -v "${PWD}/audit.mjs:/audit.mjs:ro" node:24-alpine node /audit.mjs
```

## 4. Tour

| File | What it shows |
| --- | --- |
| `compose.insecure.yaml` | The mistakes, each with the excuse that usually comes with it |
| `compose.yaml` | The reference solution |
| `app/server.mjs` | A service with a secret, a cache and one deliberate bug: `/file?path=` |
| `Dockerfile` | A numeric `USER` |
| `secrets/signing_key.txt` | An obviously fake secret, mounted as a file |
| `audit.mjs` | 14 rules over the output of `docker inspect` |

## 5. Exercises

1. Copy `compose.insecure.yaml` to `compose.work.yaml` and fix it until the audit passes, without looking at `compose.yaml`.
2. Explain why Redis fails with `cap_drop: [ALL]` until you set `user:`.
3. Make the audit fail for an image without a tag or digest.
4. Rotate the signing key without rebuilding.
5. Read the secret through `/file`, then decide what that means for the design.

Solutions are in the course: *Container Security → Lab*.

## 6. Check

```bash
node check.mjs
```

Uses its own project name and ports 18100 and 18101. It only *creates* the insecure containers to audit them, it never starts them.

## 7. Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `EACCES ... /run/secrets/signing_key` (Linux) | The host file is not readable for uid 1000. `chmod 644 secrets/signing_key.txt` for the lab |
| `web` does not become healthy | `docker compose logs web`. Usually the cache is not up or the secret file is missing |
| Port is already allocated | `WEB_PORT=8090 docker compose up -d` (PowerShell: `$env:WEB_PORT=8090`) |

## 8. Clean up

```bash
docker compose down
docker compose -f compose.insecure.yaml down
docker rmi dc10-web
```

## 9. Optional: scan the image

The scanner image is well over 100 MB and downloads a vulnerability database, so this is not part of the check:

```bash
docker save -o web.tar dc10-web
docker run --rm -v "${PWD}/web.tar:/web.tar:ro" -v dc10-trivy:/root/.cache aquasec/trivy:0.77.0 image --input /web.tar --severity HIGH,CRITICAL --ignore-unfixed
docker volume rm dc10-trivy
```

Scanning a saved archive avoids handing the Docker socket to the scanner. Delete `web.tar` afterwards.
