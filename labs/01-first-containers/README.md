# Lab 01: run, break and explore containers

Run real software without installing it, lose a change on purpose, and find out why containers exit.
The guided version with expected output is on the course site: *Module 01 → Lab*.

**You need:** Docker, running (`docker info` shows a *Server* section). About 600 MB for the images
`nginx:alpine`, `alpine:3.22`, `postgres:17-alpine` and `redis:7-alpine`.

**Windows:** use PowerShell or WSL. In Git Bash, run `export MSYS_NO_PATHCONV=1` first, because it
rewrites arguments such as `/usr/share/nginx/html`.

## Run it

```bash
cd labs/01-first-containers

# 1. A web server on http://localhost:8080
docker run -d --name dc01-web -p 8080:80 nginx:alpine

# 2. Edit the page inside the container, then recreate the container: the edit is gone
docker exec -it dc01-web sh
#    inside: echo '<h1>Edited inside</h1>' > /usr/share/nginx/html/index.html
#    inside: exit
docker stop dc01-web
docker start dc01-web        # the edit is still there
docker rm -f dc01-web
docker run -d --name dc01-web -p 8080:80 nginx:alpine

# 3. Copy your own page in, or mount the folder
docker cp page/index.html dc01-web:/usr/share/nginx/html/index.html
docker rm -f dc01-web
docker run -d --name dc01-web -p 8080:80 -v "${PWD}/page:/usr/share/nginx/html:ro" nginx:alpine

# 4. A throwaway Linux shell
docker run --rm -it alpine:3.22 sh

# 5. A database and a cache
docker run -d --name dc01-db -e POSTGRES_PASSWORD=not-a-real-secret postgres:17-alpine
docker exec -it dc01-db psql -U postgres -c "select version()"
docker run -d --name dc01-redis redis:7-alpine
docker exec dc01-redis redis-cli set greeting hello

# 6. Three containers that do not stay up. Why?
docker run -d --name dc01-nopass postgres:17-alpine
docker run -d --name dc01-idle alpine:3.22
docker run -d --name dc01-missing alpine:3.22 node --version
docker ps -a --filter name=dc01-
```

## Tour

| File | Purpose |
| --- | --- |
| `page/index.html` | A page to copy or mount into nginx |
| `check.mjs` | Optional automated check of everything above. Needs Node 24: `node check.mjs` |

## Exercises

1. Run a second nginx next to the first one, on port 8081.
2. Get the exit code and the start command of `dc01-nopass` with `docker inspect --format`.
3. Start a container that fails with exit code 3, and find its error message.
4. Print the Node version of `node:24-alpine` without leaving a container behind.
5. Measure how long `docker stop` takes for `sleep 600` in Alpine, and explain the exit code.

Solutions are in the lab page on the course site (`docs/modules/01-first-containers/lab.md`).

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `Cannot connect to the Docker daemon` / `error during connect` | The engine is not running. Start Docker Desktop, or `sudo systemctl start docker`. |
| `port is already allocated` | Something uses 8080. Publish another port, such as `-p 8081:80`. Then remove the half-created container with `docker rm`. |
| `The container name "/dc01-web" is already in use` | An old container has that name. `docker rm -f dc01-web`, then try again. |
| The mounted page gives 403 or 404 | You are not in the lab folder. The left side of `-v` must be the folder that contains `index.html`. |
| `C:/Program Files/Git/...` in an error | Git Bash rewrote the path. See the Windows note above. |
| `psql` says the server is not ready | The first start takes a few seconds. Wait and repeat the command. |

## Clean up

Removes only this lab's containers. `-v` also removes the anonymous volumes created by Postgres and Redis.

```bash
docker rm -f -v dc01-web dc01-web2 dc01-db dc01-redis dc01-nopass dc01-idle dc01-missing dc01-token dc01-sleep
```

"No such container" for the ones you never started is fine. The images stay for later modules.
