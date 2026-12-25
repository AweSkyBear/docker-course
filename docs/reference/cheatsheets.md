# Cheat sheets

Commands work in bash and PowerShell unless noted. Replace names such as `web` and `myapp`.

## CLI by task

### Run

| Task | Command |
| --- | --- |
| Run in the background with a name and a port | `docker run -d --name web -p 127.0.0.1:8080:80 nginx:alpine` |
| One command, then clean up | `docker run --rm alpine:3.22 cat /etc/os-release` |
| Interactive shell in a new container | `docker run --rm -it alpine:3.22 sh` |
| Shell in a running container | `docker exec -it web sh` |
| Look inside an image whose entrypoint is in the way | `docker run --rm -it --entrypoint sh myapp` |
| Stop, start, restart | `docker stop web`, `docker start web`, `docker restart web` |
| Remove, even if it is running | `docker rm -f web` |

### Look

| Task | Command |
| --- | --- |
| Running containers, all containers | `docker ps`, `docker ps -a` |
| Follow the logs, starting at the last 50 lines | `docker logs -f --tail 50 web` |
| CPU and memory right now | `docker stats --no-stream` |
| Processes in a container | `docker top web` |
| Everything Docker knows about it | `docker inspect web` |
| Published ports | `docker port web` |
| Files changed since the start | `docker diff web` |
| Copy a file out or in | `docker cp web:/etc/nginx/nginx.conf .` |
| What happens in the daemon | `docker events --since 10m` |

### Images

| Task | Command |
| --- | --- |
| Build | `docker build -t myapp:dev .` |
| Build one stage | `docker build --target test .` |
| Build with full output, without cache | `docker build --no-cache --progress=plain .` |
| List | `docker image ls` |
| Layers and their commands | `docker history myapp:dev` |
| Second name | `docker tag myapp:dev ghcr.io/me/myapp:1.4.2` |
| Push, pull | `docker push ghcr.io/me/myapp:1.4.2`, `docker pull …` |
| Digest and platforms in the registry | `docker buildx imagetools inspect node:24-alpine` |
| To a file and back | `docker save -o app.tar myapp:dev`, `docker load -i app.tar` |

### Volumes and networks

| Task | Command |
| --- | --- |
| List | `docker volume ls`, `docker network ls` |
| Create | `docker volume create data`, `docker network create shop` |
| Who is attached? | `docker network inspect shop` |
| Look into a volume | `docker run --rm -v data:/data:ro alpine:3.22 ls -la /data` |
| Attach a running container | `docker network connect shop web` |
| Remove (volume: **deletes the data**) | `docker volume rm data`, `docker network rm shop` |

## docker run flags

| Flag | Meaning |
| --- | --- |
| `-d` | Run in the background |
| `--rm` | Remove the container and its anonymous volumes when it exits |
| `-it` | Interactive with a terminal |
| `--name web` | Fixed name |
| `-p 127.0.0.1:8080:80` | host address : host port : container port |
| `-e KEY=value`, `--env-file .env` | Environment variables |
| `-v data:/path` | Named volume |
| `-v "${PWD}:/src"` | Bind mount of the current folder |
| `--mount type=bind,src=…,dst=…,readonly` | The explicit form. Fails if the source is missing |
| `--network shop` | Join a network |
| `-w /src`, `-u 1000:1000` | Working directory, user |
| `--restart unless-stopped` | Restart policy |
| `--init` | Small init process as PID 1: forwards signals, reaps zombies |
| `-m 256m`, `--cpus 0.5`, `--pids-limit 100` | Limits |
| `--read-only`, `--tmpfs /tmp` | Read-only root filesystem with a writable `/tmp` |
| `--cap-drop ALL`, `--security-opt no-new-privileges` | Drop privileges |
| `--platform linux/amd64` | Use this platform, emulated if necessary |
| `--entrypoint sh` | Replace the entrypoint |

Flags go **before** the image name. Everything after it is the command for the container.

## Dockerfile instructions

| Instruction | Purpose | Remember |
| --- | --- | --- |
| `# syntax=docker/dockerfile:1` | Newest stable Dockerfile syntax | Must be the first line |
| `FROM image AS name` | Start a stage | Name every stage you refer to |
| `ARG NAME=default` | Build-time variable | Visible in the history. Before `FROM` it exists only for `FROM` lines |
| `ENV KEY=value` | Variable for build and runtime | Not for secrets |
| `WORKDIR /app` | Create and enter a directory | Better than `RUN cd` |
| `COPY src dst` | Copy from the context | `--from=stage`, `--chown=user`, `--chmod=755` |
| `ADD` | `COPY` plus URLs and tar extraction | Use `COPY` unless you need that |
| `RUN cmd` | Run and save as a layer | `--mount=type=cache`, `secret`, `bind` |
| `USER node` | User from here on, also at runtime | Create the user first if the image has none |
| `EXPOSE 3000` | Documentation | Publishes nothing |
| `HEALTHCHECK CMD …` | Built-in health check | Ignored by Kubernetes |
| `ENTRYPOINT ["…"]` | Fixed part of the command | Exec form |
| `CMD ["…"]` | Default command or arguments | Exec form. Only the last one counts |
| `STOPSIGNAL SIGQUIT` | Signal of `docker stop` | nginx uses it for a graceful stop |
| `LABEL key=value` | Metadata | `org.opencontainers.image.source` links to the repository |

## Compose

### Commands

| Task | Command |
| --- | --- |
| Start and wait until everything is healthy | `docker compose up -d --build --wait` |
| Status, including finished one-off services | `docker compose ps -a` |
| Logs of two services | `docker compose logs -f api worker` |
| Shell in a running service | `docker compose exec api sh` |
| One-off command in a new container | `docker compose run --rm api npm test` |
| Rebuild and replace one service | `docker compose up -d --build api` |
| Sync on save | `docker compose watch` |
| Show the merged configuration | `docker compose config` |
| Two files | `docker compose -f compose.yaml -f compose.prod.yaml up -d` |
| With a profile | `docker compose --profile tools up -d` |
| Stop and remove containers and networks | `docker compose down` |
| Also delete the volumes, **including data** | `docker compose down -v` |

### Keys of a service

| Key | Example |
| --- | --- |
| `image`, `build` | `build: { context: ., target: dev }` |
| `command`, `entrypoint` | `command: [node, src/worker.mjs]` |
| `ports` | `['127.0.0.1:8080:80']` |
| `environment`, `env_file` | `environment: { DB_HOST: db }` |
| `volumes` | `['db-data:/var/lib/postgresql/data', './conf:/etc/app:ro']` |
| `depends_on` | `db: { condition: service_healthy }` |
| `healthcheck` | `test`, `interval`, `timeout`, `retries`, `start_period`, `start_interval` |
| `networks`, `secrets`, `configs` | Lists of names defined at the top level |
| `profiles` | `[tools]`. The service starts only when asked for |
| `restart`, `init`, `stop_grace_period` | `unless-stopped`, `true`, `30s` |
| `read_only`, `tmpfs`, `cap_drop`, `security_opt` | `true`, `[/tmp]`, `[ALL]`, `['no-new-privileges:true']` |
| `deploy.resources.limits` | `{ cpus: '0.5', memory: 256M, pids: 100 }` |
| `logging` | `{ driver: json-file, options: { max-size: 10m, max-file: '3' } }` |
| `develop.watch` | `{ action: sync, path: ./src, target: /app/src }` |

### Interpolation

| Syntax | Result |
| --- | --- |
| `${VAR}` | Value, or empty with a warning |
| `${VAR:-default}` | Default if unset **or empty** |
| `${VAR-default}` | Default only if unset |
| `${VAR:?message}` | Stop with this message if unset or empty |
| `$$` | A literal `$` |

## buildx and Bake

| Task | Command |
| --- | --- |
| Builders | `docker buildx ls` |
| Create one for multi-platform builds | `docker buildx create --name multi --driver docker-container --use` |
| Two platforms, push | `docker buildx build --platform linux/amd64,linux/arm64 -t ghcr.io/me/app:1 --push .` |
| Pass a build secret | `docker build --secret id=npmrc,src=.npmrc .` |
| Export files instead of an image | `docker build --target export --output type=local,dest=out .` |
| Attach SBOM and provenance | `docker buildx build --sbom=true --provenance=mode=max --push …` |
| Add a tag without rebuilding | `docker buildx imagetools create --tag repo/app:main repo/app:3f9c2d1` |
| Check a Dockerfile for problems | `docker build --check .` |
| Bake: all, one, only show | `docker buildx bake`, `docker buildx bake test`, `docker buildx bake --print` |
| Size of the build cache | `docker buildx du` |

## inspect recipes

`--format` takes a Go template. Use single quotes, as here, in bash and PowerShell.

```bash
# Why did it stop? Exit code, killed for memory, error text
docker inspect --format '{{.State.ExitCode}} {{.State.OOMKilled}} {{.State.Error}}' web

# Health status, then the output of the latest probes
docker inspect --format '{{.State.Health.Status}}' web
docker inspect --format '{{range .State.Health.Log}}{{.ExitCode}} {{.Output}}{{end}}' web

# IP address per network
docker inspect --format '{{range $name, $net := .NetworkSettings.Networks}}{{$name}} {{$net.IPAddress}}{{println}}{{end}}' web

# Mounts, environment, restart policy and count
docker inspect --format '{{json .Mounts}}' web
docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' web
docker inspect --format '{{.HostConfig.RestartPolicy.Name}} {{.RestartCount}}' web

# User, command and platform of an image
docker image inspect --format '{{.Config.User}} {{.Config.Entrypoint}} {{.Config.Cmd}} {{.Os}}/{{.Architecture}}' myapp

# Tables of your own
docker ps -a --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
docker stats --no-stream --format 'table {{.Name}}\t{{.MemUsage}}\t{{.CPUPerc}}'
```

Templates with double quotes inside, such as `index .Config.Labels "key"`, lose them in Windows PowerShell 5.1. Use
`docker inspect web | ConvertFrom-Json` there.

## Cleaning up

Look first: `docker system df`. Then choose the smallest broom.

| Command | Deletes |
| --- | --- |
| `docker rm web`, `docker image rm myapp:dev` | Exactly this |
| `docker container prune` | All stopped containers |
| `docker image prune` | Images without a name ("dangling") |
| `docker image prune -a` | **Every** image that no container uses. You will download them again |
| `docker builder prune` | Unused build cache |
| `docker network prune` | Networks without containers |
| `docker volume prune` | Unused **anonymous** volumes |
| `docker volume prune -a` | Unused named volumes too: **your databases** |

A database whose container has been removed counts as "unused". That is why this course removes volumes only by name.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Finished successfully |
| 1 | The application reported an error. Read the logs |
| 125 | Docker itself failed, for example because of an invalid flag |
| 126 | The command exists but cannot be executed |
| 127 | Command not found |
| 137 | SIGKILL: out of memory, or `docker stop` ran out of patience |
| 139 | SIGSEGV, crash in native code |
| 143 | SIGTERM, stopped as requested |

## kubectl

| Task | Command |
| --- | --- |
| Apply a file, show what would change | `kubectl apply -f app.yaml`, `kubectl diff -f app.yaml` |
| Overview | `kubectl get pods,svc,deploy -o wide` |
| Why does the pod not start? Read the events at the end | `kubectl describe pod NAME` |
| Logs, logs of the crashed predecessor | `kubectl logs deploy/api -f`, `kubectl logs NAME --previous` |
| Shell | `kubectl exec -it deploy/api -- sh` |
| Reach a service locally | `kubectl port-forward svc/web 8080:80` |
| Follow a rollout, go back | `kubectl rollout status deploy/api`, `kubectl rollout undo deploy/api` |
| Scale | `kubectl scale deploy/api --replicas 3` |
| Restart all pods gently | `kubectl rollout restart deploy/api` |
| Set the default namespace | `kubectl config set-context --current --namespace shop` |

## A production Dockerfile to copy

For Node with a build step. Other languages: [recipes](/modules/06-production-dockerfiles/04-recipes-by-language).

```dockerfile
# syntax=docker/dockerfile:1
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY . .
RUN npm run build

FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/healthz').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/server.js"]
```

```text
# .dockerignore
.git
node_modules
dist
.env*
*.log
Dockerfile
compose*.yaml
```

## A Compose skeleton to copy

```yaml
name: myapp

services:
  api:
    image: ghcr.io/me/myapp:${TAG:?set TAG}
    ports: ['127.0.0.1:8080:3000']
    environment:
      DB_HOST: db
      DB_PASSWORD_FILE: /run/secrets/db_password # your application has to support this
    secrets: [db_password]
    networks: [front, back]
    depends_on:
      db: { condition: service_healthy }
    restart: unless-stopped
    read_only: true
    tmpfs: [/tmp]
    cap_drop: [ALL]
    security_opt: ['no-new-privileges:true']
    deploy:
      resources:
        limits: { cpus: '1.0', memory: 256M, pids: 100 }
    logging: &logging
      driver: json-file
      options: { max-size: 10m, max-file: '3' }

  db:
    image: postgres:17-alpine
    environment:
      POSTGRES_PASSWORD_FILE: /run/secrets/db_password
    secrets: [db_password]
    volumes: ['db-data:/var/lib/postgresql/data']
    networks: [back]
    healthcheck:
      test: [CMD, pg_isready, -h, 127.0.0.1, -U, postgres]
      interval: 10s
      timeout: 3s
      retries: 5
      start_period: 30s
      start_interval: 1s
    restart: unless-stopped
    logging: *logging

networks:
  front: {}
  back:
    internal: true

volumes:
  db-data: {}

secrets:
  db_password:
    file: ./secrets/db_password.txt
```

The complete, tested version of this idea is the [capstone](/modules/13-capstone/02-build).
