# Lab 04 · Wire up three containers

## 1. Goal

Connect a proxy, a web page and an API by hand, with a Redis store behind them on a separate network.
Prove that the proxy cannot reach the store, then fix two different causes of `502 Bad Gateway`.

```text
        dc04-frontend                    dc04-backend (internal)
┌──────────────────────────┐     ┌──────────────────────────┐
│  proxy  ──►  web         │     │                  store   │
│    └──────►  api ────────┼─────┼──►  api  ──►      ▲      │
└──────────────────────────┘     └──────────────────────────┘
   host port 8084 ──► proxy:80 (the only published port)
```

The full walkthrough with explanations is in the course: `docs/modules/04-networking/lab.md`.

## 2. Prerequisites

- Docker running, host port 8084 free (or change the left side of `-p 8084:80`)
- A terminal in this folder: bash, zsh or PowerShell. In Windows PowerShell, type `curl.exe`, not `curl`

## 3. Run it

```bash
docker build -t dc04-web web
docker build -t dc04-api api
docker network create dc04-frontend
docker network create --internal dc04-backend
docker run -d --name dc04-store --network dc04-backend --network-alias store redis:7-alpine
docker run -d --name dc04-web --network dc04-frontend --network-alias web dc04-web
docker run -d --name dc04-api --network dc04-frontend --network-alias api dc04-api
docker network connect dc04-backend dc04-api
docker run -d --name dc04-proxy --network dc04-frontend -p 8084:80 -v "${PWD}/proxy/default.conf:/etc/nginx/conf.d/default.conf:ro" nginx:alpine
curl.exe http://localhost:8084/api/
```

Expected: `{"visits":1,"servedBy":"<container id>"}`. Start the proxy last: nginx exits if `web` or `api`
cannot be resolved at startup.

Puzzle A, a broken proxy configuration:

```bash
docker rm -f dc04-proxy
docker run -d --name dc04-proxy --network dc04-frontend -p 8084:80 -v "${PWD}/broken/default.conf:/etc/nginx/conf.d/default.conf:ro" nginx:alpine
```

Puzzle B, a correct proxy and a broken API (restore the good proxy first):

```bash
docker rm -f dc04-api
docker run -d --name dc04-api --network dc04-frontend --network-alias api --env-file broken/api.env dc04-api
docker network connect dc04-backend dc04-api
docker restart dc04-proxy
```

Both answer 502 on `/api/`. Read `docker logs dc04-proxy` and find out why.

`node check.mjs` (optional, needs Node 24) runs everything with its own names and cleans up.

## 4. Tour

| Path | What it is |
| --- | --- |
| `web/`, `api/` | Two zero-dependency Node servers, each with a small Dockerfile |
| `proxy/default.conf` | Routing by path, overwriting `X-Forwarded-*` |
| `proxy/resolver.conf` | The same routing, resolving names while running |
| `broken/default.conf` | Puzzle A |
| `broken/api.env` | Puzzle B |
| `check.mjs` | Automated check, used by CI |

## 5. Exercises

1. Reach the store from a shell that shares the API's network namespace.
2. Give the API a different IP address and watch the proxy fail. Fix it in two ways.
3. Forge `X-Forwarded-For` and show that the API does not believe it.
4. Start the proxy on the wrong network and explain the message in its log.
5. Take the store away and describe what each layer reports.

Solutions are in the lesson page.

## 6. Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `dc04-proxy` exits immediately | `docker logs dc04-proxy`: usually `host not found in upstream`. Start `web` and `api` first, on `dc04-frontend` |
| `/api/` answers 503 | The API cannot reach the store. Did you run `docker network connect dc04-backend dc04-api`? |
| `port is already allocated` | Use another host port, e.g. `-p 8094:80` |
| Git Bash mangles `/etc/nginx/...` | Prefix the command with `MSYS_NO_PATHCONV=1`, or use PowerShell |

## 7. Clean up

```bash
docker rm -f -v dc04-proxy dc04-web dc04-api dc04-store
docker network rm dc04-frontend dc04-backend
docker rmi dc04-web dc04-api
```
