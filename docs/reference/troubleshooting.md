# Troubleshooting by symptom

Search this page for a few literal words of your error message. For a problem without a message, use the
[systematic method](/modules/11-operations/03-debugging) and these four commands first:

```bash
docker ps -a                       # is it running? which exit code?
docker logs --tail 50 web          # what did the process say?
docker inspect web                 # what did Docker actually configure?
docker events --since 10m          # what did the daemon do? (stop with Ctrl+C)
```

## Docker itself does not work

### `Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?`

On Windows the text is `open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified`.

**Cause.** The CLI works, but the engine is not running, or the CLI talks to the wrong one.

**Fix.** Start Docker Desktop, or on Linux `sudo systemctl start docker`. Still failing? `docker context ls` shows which engine
the CLI uses. A leftover `DOCKER_HOST` variable overrides it. → [Setup](/start/setup)

### `permission denied while trying to connect to the Docker daemon socket`

**Cause.** On Linux your user may not use the socket.

**Fix.** `sudo usermod -aG docker $USER`, then log out and in again. Know what this means: members of that group are
effectively root on the machine. → [Threat model](/modules/10-security/01-threat-model)

### Docker Desktop on Windows stops at startup and names a file in `...\AppData\Local\Docker\run\`

**Cause.** After a crash, a leftover socket file such as `dockerInference` remains, and Docker Desktop cannot replace it.

**Fix.** Quit Docker Desktop completely, rename the folder `run` to `run.bak`, and start again. The folder is recreated. Images,
containers and volumes are stored elsewhere and are not affected. Do **not** choose "Reset to factory defaults" for this: it
deletes all of them. → [Setup](/start/setup)

### `WSL 2 is not installed` or `Virtualization support not detected`

**Fix.** Run `wsl --install` or `wsl --update` in an administrator terminal and restart. For the second message, enable
virtualization (Intel VT-x, AMD-V/SVM) in the BIOS or UEFI settings. → [Setup](/start/setup)

## The container does not start

### `Bind for 0.0.0.0:8080 failed: port is already allocated`

A variant is `ports are not available: ... Only one usage of each socket address`.

**Cause.** Another container (first text) or another program (second text) uses the host port.

**Fix.** `docker ps --filter publish=8080` finds the container. For other programs: `netstat -ano | findstr :8080` on Windows,
`lsof -i :8080` on macOS and Linux. Or use another host port: `-p 8081:80`. → [Ports](/modules/04-networking/01-ports-and-localhost)

### `Conflict. The container name "/web" is already in use by container "..."`

**Cause.** A stopped container keeps its name.

**Fix.** `docker rm web`, or `docker start web` if you want that one back. Use `--rm` for throwaway containers.
→ [Lifecycle](/modules/01-first-containers/04-inspect-and-clean-up)

### `exec /entrypoint.sh: no such file or directory`, although the file exists

**Cause.** What is missing is the interpreter in the first line. Usually the script has Windows line endings (CRLF), so Linux
looks for `/bin/sh` followed by a carriage return. Or the script asks for `bash` on Alpine, which has none.

**Fix.** Save the file with LF and keep it that way with a `.gitattributes` line: `*.sh text eol=lf`. For the second case use
`#!/bin/sh`. → [CMD & ENTRYPOINT](/modules/02-building-images/03-cmd-entrypoint-env)

### `exec format error`

**Cause.** The image or binary was built for another CPU, typically arm64 from an Apple Silicon Mac on an amd64 server. Rarely: a
script without a `#!` line.

**Fix.** Compare the `Architecture` field in `docker image inspect myapp` with the server's `OS/Arch` in `docker version`. Build for the target:
`docker buildx build --platform linux/amd64`. → [Multi-platform images](/modules/07-buildkit/03-multi-platform)

### `exec: "node": executable file not found in $PATH`

The container ends with code 127 or never starts.

**Cause.** The command does not exist in this image: a typo, a missing package, or a final stage without that tool.

**Fix.** Look inside: `docker run --rm -it --entrypoint sh myapp`. → [CMD & ENTRYPOINT](/modules/02-building-images/03-cmd-entrypoint-env)

### `exec: "/entrypoint.sh": permission denied`

Exit code 126.

**Cause.** The file is not executable. Git on Windows does not set that bit.

**Fix.** `COPY --chmod=755 entrypoint.sh /`, or in git `git update-index --chmod=+x entrypoint.sh`.
→ [CMD & ENTRYPOINT](/modules/02-building-images/03-cmd-entrypoint-env)

### The container exits immediately with code 0

**Cause.** The main process finished. A container lives as long as PID 1. A shell without a terminal ends at once, and so does a
service that puts itself in the background.

**Fix.** Run the service in the foreground (`nginx -g 'daemon off;'`), or add `-it` for a shell.
→ [What a container is](/modules/01-first-containers/01-what-is-a-container)

### Exit code 137

**Cause.** SIGKILL. Either the memory limit was reached, or `docker stop` waited 10 seconds without an answer.

**Fix.** `docker inspect` tells the two apart:

```bash
docker inspect --format '{{.State.OOMKilled}}' web
```

`true`: raise the limit or fix the leak. `false`, after a stop: the process does not handle SIGTERM.
→ [Limits](/modules/11-operations/02-limits-and-metrics), [signals](/modules/06-production-dockerfiles/03-signals-and-health)

### The container restarts again and again

**Cause.** The process crashes, and the restart policy hides it.

**Fix.** `docker logs --tail 50 web` still has the output of the last attempts. Stop the loop with
`docker update --restart no web`. → [Restart policies](/modules/11-operations/04-reliability-and-disk)

### `Read-only file system` or `EROFS`

**Cause.** The container runs with `read_only: true` and the application wants to write.

**Fix.** Find the path in the message and mount a `tmpfs` there, or a volume if the data matters.
→ [Least privilege](/modules/10-security/02-least-privilege)

## The network

### The browser shows "connection reset" or "empty response" on a published port

**Cause.** The application listens on `127.0.0.1` **inside** the container, where only the container itself can reach it.

**Fix.** Listen on `0.0.0.0`. Development servers often need a flag for it, such as `--host`.
→ [Ports & localhost](/modules/04-networking/01-ports-and-localhost)

### `connect ECONNREFUSED 127.0.0.1:5432` between containers

**Cause.** The application connects to `localhost`, which is its own container and not the database.

**Fix.** Use the service name and the container port: `db:5432`. If the address is already right, the database is not ready yet.
→ [Networks & DNS](/modules/04-networking/02-networks-and-dns)

### `getaddrinfo ENOTFOUND db`, `could not translate host name "db"`

**Cause.** The two containers share no user-defined network, or the other container is not running. The default `bridge` network has
no DNS for container names.

**Fix.** `docker network inspect` shows the members. Put both on one network, or both services in one Compose project.
→ [Networks & DNS](/modules/04-networking/02-networks-and-dns)

### A container cannot reach a program on the host

**Fix.** Use the name `host.docker.internal`. On Linux add `--add-host host.docker.internal:host-gateway`, in Compose
`extra_hosts: ['host.docker.internal:host-gateway']`. On Linux the program must also listen on more than `127.0.0.1`.
→ [Ports & localhost](/modules/04-networking/01-ports-and-localhost)

### nginx answers `502 Bad Gateway`, often just after a redeploy

**Cause.** The backend is down, the port is wrong, or nginx still uses the old IP address of a recreated container.

**Fix.** Read `docker logs` of the proxy. It names the address it tried. For the last case use
`resolver 127.0.0.11 valid=10s;` and a variable in `proxy_pass`. → [Reverse proxy](/modules/04-networking/03-reverse-proxy)

### `Pool overlaps with other one on this address space`, or no network inside a VPN

**Cause.** Docker's private address range collides with another network.

**Fix.** Remove unused networks by name, or set your own `subnet` for the network, or `default-address-pools` in the daemon
configuration. → [Networks & DNS](/modules/04-networking/02-networks-and-dns)

## Building

### `COPY failed: file not found in build context`, `failed to calculate checksum of ref ...: "/dist": not found`

**Cause.** The path is relative to the build context, not to the Dockerfile. Or `.dockerignore` excludes the file. Or it lies outside
the context, and `COPY ../shared` can never work.

**Fix.** Check the last argument of `docker build` and the ignore file. Use a higher folder as the context with `-f path/Dockerfile`,
or a [named context](/modules/07-buildkit/02-secrets-and-outputs). → [First Dockerfile](/modules/02-building-images/01-first-dockerfile)

### `npm ci` runs again after every small change

**Cause.** `COPY . .` comes before the installation, so every change invalidates the cache.

**Fix.** Copy the lock file, install, then copy the source. → [Layers & cache](/modules/02-building-images/02-layers-and-cache)

### `Unable to locate package`, or `404 Not Found` from `apt-get install`

**Cause.** The package list comes from an old cached layer.

**Fix.** One instruction: `RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*`.
→ [Layers & cache](/modules/02-building-images/02-layers-and-cache)

### `Error loading shared library ld-linux-x86-64.so.2`, or `not found` for a binary that is there

**Cause.** A program built for glibc runs on Alpine, which uses musl. Often `node_modules` was copied from the host.

**Fix.** Add `node_modules` to `.dockerignore` and install inside the image, or use a `-slim` base image.
→ [Base images](/modules/06-production-dockerfiles/02-base-images)

### `Multi-platform build is not supported for the docker driver`

**Fix.** Create another builder: `docker buildx create --name multi --driver docker-container --use`. Or enable the containerd
image store. → [Multi-platform images](/modules/07-buildkit/03-multi-platform)

### `image "docker.io/library/app:dev": already exists`

**Cause.** Several Compose services have `build:` and the same `image:` name. They export the same tag at the same time.

**Fix.** Remove `image:` from those services, or build the image in only one of them. The layers are shared either way.
→ [Capstone, M2](/modules/13-capstone/02-build)

## Registries

### `toomanyrequests: You have reached your ... pull rate limit`

**Cause.** Docker Hub limits downloads, for anonymous users per IP address. CI runners and offices share one.

**Fix.** `docker login`, also in CI. Use a cache or mirror if you pull a lot. → [Images & registries](/modules/01-first-containers/02-images-and-registries)

### `pull access denied for myapp, repository does not exist or may require 'docker login'`

**Cause.** A typo, a private repository, or an image that exists only under another name. Without a registry in the name, Docker asks
Docker Hub.

**Fix.** Write the full name, `ghcr.io/me/myapp:1.4.2`. For a local image compare with `docker image ls`.
→ [Tagging & pushing](/modules/02-building-images/04-tags-and-pushing)

### `denied: requested access to the resource is denied` when pushing

**Fix.** Tag the image with your own namespace and log in to that registry. In GitHub Actions the job needs
`permissions: packages: write`. → [GitHub Actions](/modules/08-cicd/02-github-actions)

### `no matching manifest for linux/arm64/v8 in the manifest list entries`

**Cause.** The image was never built for your CPU.

**Fix.** Look for another tag, or accept emulation with `--platform linux/amd64`. → [Multi-platform](/modules/07-buildkit/03-multi-platform)

### `x509: certificate signed by unknown authority`

**Cause.** A company proxy opens TLS connections and signs them with its own certificate. Your browser knows it, the daemon and the
containers do not.

**Fix.** For pulls, add the company's root certificate to the operating system and restart Docker. For `RUN npm ci` and similar, copy it
into the image and register it (`update-ca-certificates`), or set `NODE_EXTRA_CA_CERTS`. Do not switch off TLS verification.
→ [Setup](/start/setup)

## Files and data

### `EACCES: permission denied`, `Permission denied` on a mounted folder

**Cause.** The user in the container has another number (UID) than the owner of the files. Names do not matter, numbers do.

**Fix.** Compare `docker exec web id` with `ls -ln`. Give the folder in the image to the right user before the volume is first
used (`COPY --chown`, `RUN chown`), or start with `-u`. Avoid `chmod 777`. → [Bind mounts & permissions](/modules/03-data/02-bind-mounts)

### Scripts in `/docker-entrypoint-initdb.d` do not run, or a new `POSTGRES_PASSWORD` has no effect

A typical message is `password authentication failed for user "postgres"`.

**Cause.** The database image does both only when the data directory is empty. Your volume is from an earlier start.

**Fix.** Use a migration, or `ALTER ROLE`. If the data does not matter, remove the volume by name and start again.
→ [Databases](/modules/03-data/03-databases-and-backups)

### The data is gone after recreating the container

**Cause.** It was in the writable layer, in an anonymous volume, or the volume was mounted at the wrong path.

**Fix.** Compare the mount with the path in the image's documentation. For PostgreSQL up to 17 that is `/var/lib/postgresql/data`, from 18 on
`/var/lib/postgresql`. → [Volumes](/modules/03-data/01-volumes)

### `node_modules` disappears when I mount my source code

**Cause.** A bind mount hides everything the image has at that path.

**Fix.** Put a volume on `/app/node_modules`, or use `docker compose watch`. → [Dev loop](/modules/05-compose/04-dev-loop)

### `no space left on device`

**Cause.** Images, build cache, logs or volumes have filled the disk, or on Docker Desktop the virtual disk.

**Fix.** `docker system df` shows what it is. Start with `docker builder prune` and `docker image prune`. Look for containers without
[log rotation](/modules/11-operations/01-logging). Do not add `--volumes` to a prune command without reading what it lists.
→ [Disk hygiene](/modules/11-operations/04-reliability-and-disk)

## Compose

### The application starts before the database is ready

**Cause.** The short form of `depends_on` waits for "started", not for "ready".

**Fix.** Add a `healthcheck` to the database and `condition: service_healthy` to `depends_on`. The application should still retry:
databases also restart later. → [Startup order](/modules/05-compose/02-startup-and-health)

### My code change has no effect

**Cause.** The container still runs the old image. `docker compose up` does not rebuild on its own, and `restart` never uses a new image.

**Fix.** `docker compose up -d --build`. On a server: `docker compose pull`, then `up -d`. A moving tag like `latest` that is
already present is not downloaded again. → [Compose basics](/modules/05-compose/01-compose-basics)

### `The "DB_PASSWORD" variable is not set. Defaulting to a blank string.`

**Cause.** Compose replaces `${…}` from your shell and from `.env` next to the Compose file. `env_file:` only sets variables inside
the container.

**Fix.** `docker compose config` shows the result. Use `${DB_PASSWORD:?missing}` to stop instead of continuing with nothing.
→ [Config & profiles](/modules/05-compose/03-config-and-profiles)

### `dependency failed to start: container ... is unhealthy`

**Fix.** The cause is in the dependency, not in the service you were starting. Read its logs and the output of its health check:

```bash
docker inspect --format '{{range .State.Health.Log}}{{.ExitCode}} {{.Output}}{{end}}' shop-db-1
```

A frequent reason is a check that uses `curl` in an image without `curl`. → [Startup & health](/modules/05-compose/02-startup-and-health)

## Behind a proxy or TLS terminator

### Endless redirects, `http://` links on an HTTPS page, wrong client addresses in the logs

**Cause.** TLS ends at the proxy. The application sees plain HTTP from the proxy's address.

**Fix.** The proxy sends `X-Forwarded-Proto` and `X-Forwarded-For`, and the application is configured to trust them, but only from the
proxy. → [Reverse proxy](/modules/04-networking/03-reverse-proxy)
