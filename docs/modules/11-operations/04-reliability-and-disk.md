# Restart policies, upgrades & disk hygiene

> After this lesson you can keep a Docker host running through crashes, reboots and updates, upgrade an
> image with a way back, and free disk space without deleting anything you will miss.

## Why it matters

A small server runs your app for a year without attention. Then the provider reboots it for maintenance,
and only half of the containers come back. You start the others by hand, pull "the latest" database image
while you are at it, and the database refuses its old data directory. To make room for a backup, somebody
runs a cleanup command found on the internet, and it deletes the volume of a container that happened to be
stopped.

Each of these steps has a boring, safe version. This lesson collects them.

## Restart policies

A **restart policy** tells the daemon what to do when a container ends.

| Policy | After a crash | After `docker stop` | After a daemon restart or reboot |
| --- | --- | --- | --- |
| `no` (default) | Stays down | Stays down | Stays down |
| `on-failure[:N]` | Restarts on a non-zero exit code, at most N times | Stays down | Not started |
| `always` | Restarts | Stays down | **Starts, even if you had stopped it** |
| `unless-stopped` | Restarts | Stays down | Starts, unless you had stopped it |

For services, `unless-stopped` is almost always the right choice: it survives reboots and respects your
decision to stop something. For one-off jobs such as migrations, use `no` or `on-failure:3`.

```yaml
services:
  api:
    image: ghcr.io/acme/api:1.4.2
    restart: unless-stopped
```

On a Linux server the daemon itself must start at boot too: `sudo systemctl enable docker`. Docker Desktop
is not a server platform: it starts with your user session.

### Backoff

Docker does not restart in a tight loop. The first restart follows after 100 ms, and the delay then doubles
with each failure up to one minute. If the container stays up for at least 10 seconds, the delay is reset.
In a test, a container that failed immediately had been restarted 8 times after 15 seconds:

```bash
docker inspect --format '{{.RestartCount}} {{.State.Status}}' crashy
```

```text
8 restarting
```

A restart policy hides failures as much as it heals them. Alert on the restart count, or a service that
crashes every 20 minutes will do so for months.

### Unhealthy does not mean restarted

This surprises many people: in plain Docker, a failing `HEALTHCHECK` changes the status to `unhealthy` and
does **nothing else**. The restart policy reacts to the *process ending*, not to its health. A deadlocked
server stays up, unhealthy, forever.

What you can do about it:

- Let the app **exit** when it knows that it cannot recover. This is the simplest and best option.
- Alert on `unhealthy`: `docker ps --filter health=unhealthy`.
- Use an orchestrator. Swarm replaces unhealthy tasks, and Kubernetes has liveness probes
  ([module 12](/modules/12-orchestration/03-rollouts-and-probes)).

Small "autoheal" containers exist too. They need access to the Docker socket, which equals root on the
host. Weigh that against writing `process.exit(1)`.

## Daemon restarts and live-restore

Normally all containers stop when the daemon stops, for example during an upgrade of Docker Engine. With
`live-restore` they keep running:

```json
{ "live-restore": true }
```

Put it into `/etc/docker/daemon.json` and run `sudo systemctl reload docker`. The limits: it is meant for
patch releases and not for jumps between major versions, it does not work with Swarm services, and while
the daemon is away nobody restarts crashed containers or reads their logs. If the outage is long, the log
pipe fills up and apps can block. It is a comfort for maintenance, not high availability.

## Upgrading images safely

"Pull and restart" works until it does not. The careful version costs two more minutes.

**1. Know what runs now.** Without this step there is no way back:

```bash
docker compose images
docker inspect --format '{{index .RepoDigests 0}}' ghcr.io/acme/api:1.4.2
```

**2. Pin versions.** With `api:latest` or `postgres:17` you cannot say what "the previous version" was.
Write `1.4.2`, or a digest, into the file, and commit it.

**3. Read the release notes** for major versions, and **back up** anything with a volume. A database major
version is a migration, not an upgrade. Postgres 17 files are not readable by Postgres 18.

**4. Pull first, then switch.** Downloading during the switch only extends the downtime:

```bash
docker compose pull api
docker compose up -d --wait api
```

`up` recreates only the services whose image or configuration changed. `--wait` returns when the service is
healthy, and fails if it is not. That makes the health check your deployment gate.

**5. Go back if needed.** Restore the old version in the file (`git revert`) and run
`docker compose up -d --wait api` again. The old image is still there, *if* nobody pruned it.

Between stopping the old and starting the new container there is a gap of a few seconds. If you cannot
accept that, you need two replicas behind a proxy, or an orchestrator.

### Be careful with automatic updaters

Tools that watch the registry and restart containers whenever a tag changes are tempting. Consider what
they do: they deploy at a random time, without tests, without reading release notes, without a rollback,
and with access to the Docker socket. The best-known one, Watchtower (`containrrr/watchtower`), was
archived by its maintainers in December 2025, so it no longer receives fixes itself.

A better division of labour: let a bot (Renovate, Dependabot) **propose** new versions as pull requests,
let CI test them, and deploy through the same pipeline as your own code
([module 8](/modules/08-cicd/03-release-and-deploy)).

## Disk hygiene

### See what uses the space

```bash
docker system df
```

```text
TYPE            TOTAL     ACTIVE    SIZE      RECLAIMABLE
Images          12        6         1.661GB   851.5MB (51%)
Containers      8         6         12.51MB   16.38kB (0%)
Local Volumes   1         1         48.23MB   0B (0%)
Build Cache     131       0         618.4MB   618.4MB
```

`docker system df -v` lists every item. Two things are missing from this table: **container logs** of the
file-based drivers, and bind-mounted directories. If the numbers do not add up, look at the logs first
([lesson 1](/modules/11-operations/01-logging)).

### Clean from harmless to dangerous

| Command | Deletes | Risk |
| --- | --- | --- |
| `docker builder prune --filter until=168h` | Build cache unused for a week | None, next build is slower |
| `docker image prune` | Untagged ("dangling") images | Practically none |
| `docker container prune --filter until=24h` | Stopped containers | Their logs and writable layers |
| `docker image prune -a --filter until=720h` | Images created over 30 days ago without a container | Your rollback images |
| `docker volume rm NAME` | One volume that you name | **The data in it** |

Run them from top to bottom and stop when there is enough space. Delete volumes individually and by name,
after a look at `docker volume ls`. "Unused" for Docker means only that *no container references it at the
moment*. After `docker compose down`, that describes your production database perfectly.

::: danger The one-liner to avoid
You will find `docker system prune -a --volumes` in many answers online. It removes every stopped
container, every image without a container, all build cache and unused anonymous volumes in one go,
across all projects on the machine. On a server that is never what you want. On a laptop you share with
your own older projects, it usually is not either.
:::

### Let the build cache clean itself

BuildKit collects garbage on its own once the cache exceeds a limit. For the default builder you set it in
`daemon.json`:

```json
{
  "builder": { "gc": { "enabled": true, "defaultKeepStorage": "10GB" } }
}
```

Docker Desktop uses 20 GB by default. On a small server or a CI runner, a lower value saves surprises.

### Windows: the disk image that never shrinks

Docker Desktop with WSL 2 stores everything in one virtual disk, typically
`%LOCALAPPDATA%\Docker\wsl\disk\docker_data.vhdx`. The file **grows** on demand and does not shrink by
itself when you delete images. So you free 30 GB inside Docker, and Windows sees nothing of it.

To get the space back, first delete what you do not need, then compact the file. Quit Docker Desktop, run
`wsl --shutdown`, and in an administrator terminal use `diskpart`:

```text
select vdisk file="C:\Users\YOU\AppData\Local\Docker\wsl\disk\docker_data.vhdx"
attach vdisk readonly
compact vdisk
detach vdisk
exit
```

This is a widely used community procedure rather than an official Docker feature, so back up important
volumes before. You can also move the disk image to another drive in *Settings → Resources*, which avoids
the problem on a small system drive. Never delete the file: it contains all images, containers and volumes.

## Backups

What do you need to rebuild the host from nothing? Usually four things:

1. **Compose files and configuration**: in Git, not only on the server.
2. **Images**: in a registry, with pinned versions.
3. **Secrets**: in a password manager or secret store.
4. **Volumes**: the only part that exists nowhere else. Use the tool of the database (`pg_dump`), as shown in
   [module 3](/modules/03-data/03-databases-and-backups), and copy the result to a different machine.

Test the restore. A backup that nobody has ever restored is an assumption. Once a quarter, start the stack
on a fresh machine from those four things and note how long it takes.

## Host checklist

- [ ] Operating system and Docker Engine get security updates, with a planned time for reboots.
- [ ] SSH with keys only; the firewall allows only 22, 80 and 443.
- [ ] You know that published ports **bypass** simple `ufw` rules. Publish internal services on `127.0.0.1`.
- [ ] The Docker API is not reachable over TCP. Remote access goes through SSH (`docker context`).
- [ ] Membership in the `docker` group is treated like root.
- [ ] Containers run as non-root, with limits and without `privileged`
      ([module 10](/modules/10-security/02-least-privilege)).
- [ ] Log rotation is configured, and somebody is alerted at 80% disk usage.
- [ ] Every service has a restart policy and a health check, and you have tested one reboot.
- [ ] Backups run automatically, leave the machine, and have been restored at least once.

::: tip 🌉 Bridge
Treat the host like production code. It has a known desired state, changes are reviewed, and there is a way
back. When you find yourself typing long commands on the server from memory, something should be in a file.
:::

## ▶ Walkthrough

<SequencePlayer
  title="An image upgrade with a way back"
  :actors="[
    { id: 'you', label: 'You / CI', icon: '🧑‍💻' },
    { id: 'reg', label: 'Registry', icon: '📦' },
    { id: 'host', label: 'Docker host', icon: '🐳' },
    { id: 'api', label: 'api', icon: '🟢' },
  ]"
  :steps="[
    { from: 'you', to: 'host', label: 'record version, back up volume', say: 'Before anything changes, you know exactly which version runs, and the data is safe.' },
    { from: 'you', to: 'host', label: 'compose.yaml: 1.4.2 to 1.5.0', say: 'The new version is an explicit, committed change. The previous one is a git revert away.' },
    { from: 'host', to: 'reg', label: 'docker compose pull api', say: 'The image is downloaded while the old container still serves users.' },
    { from: 'you', to: 'host', label: 'docker compose up -d --wait api', say: 'Now the switch. Compose sees that only this service changed.' },
    { from: 'host', to: 'api', label: 'SIGTERM old, start new', say: 'The old container shuts down gracefully and the new one starts. This is the short gap of a single host setup.' },
    { from: 'api', to: 'host', label: 'unhealthy', kind: 'error', say: 'The health check of the new version fails. Because of the wait option, the command returns an error and the pipeline turns red.' },
    { from: 'you', to: 'host', label: 'git revert, up -d --wait', say: 'You go back to version 1.4.2. The old image is still on the host, so nothing has to be downloaded.' },
    { from: 'api', to: 'host', label: 'healthy', kind: 'res', say: 'The old version is healthy again. The outage took seconds, and the analysis can happen without pressure.' },
    { label: 'Prune old images days later', over: ['you', 'host'], say: 'Old images are your way back. Remove them by age, not immediately after a deployment.' },
  ]"
/>

## Common pitfalls

::: warning Expecting a health check to restart the container
In plain Docker it only sets a status. Exit from within the app, alert on `unhealthy`, or use an
orchestrator.
:::

::: warning restart: always on a one-off job
A migration that finishes with exit code 0 is started again and again. Jobs get `restart: 'no'` (with
quotes, because a bare `no` is a boolean in YAML) or `on-failure`.
:::

::: warning Pruning right after a deployment
`docker image prune -a` in the deploy script deletes the previous image, which is the one you need for a
quick rollback. Filter by age.
:::

::: warning Letting the disk fill up completely
At 100% you cannot even clean up comfortably, databases may stop, and builds fail with misleading errors.
Alert at 80% and act then.
:::

## Quiz

<Quiz :questions="[
  { q: 'A server is deadlocked and its health check fails. The policy is <code>unless-stopped</code>. What does plain Docker do?', options: ['It restarts the container after three failures', 'It marks the container unhealthy and does nothing else', 'It stops the container', 'It creates a second container'], answer: 1, explain: 'Restart policies react when the process ends. The health status is information only, unless an orchestrator acts on it.' },
  { q: 'You stopped a container on purpose. After a reboot it runs again. Which policy did it have?', options: ['<code>no</code>', '<code>on-failure</code>', '<code>unless-stopped</code>', '<code>always</code>'], answer: 3, explain: 'With always, a manually stopped container is started again when the daemon starts. unless-stopped remembers your decision.' },
  { q: 'What is the most important preparation before you switch to a new image version?', options: ['Know the exact current version and have a backup', 'Prune all old images', 'Restart the Docker daemon', 'Remove the restart policy'], answer: 0, explain: 'Without the previous version and the data there is no way back. Pruning old images would even destroy it.' },
  { q: 'After <code>docker compose down</code> you run <code>docker volume prune -a</code>. What happens to the named database volume?', options: ['It is kept, because named volumes are protected', 'It is archived', 'It is deleted, because no container references it', 'The command asks for its name'], answer: 2, explain: 'Without -a only anonymous volumes are pruned. With -a, unused named volumes go too, and after a down your database volume counts as unused.' },
  { q: 'You deleted 30 GB of images in Docker Desktop on Windows, but drive C: shows no change. Why?', options: ['Images are kept in the recycle bin', 'The deletion takes 24 hours', 'The images were still in use', 'The virtual disk file grows but does not shrink on its own'], answer: 3, explain: 'The space is free inside the virtual disk and will be reused by Docker. To return it to Windows, the VHDX file has to be compacted.' },
]" />

## Key takeaways

- Use `unless-stopped` for services and `no` or `on-failure` for jobs. Watch the restart count.
- A failing health check does **not** restart anything in plain Docker.
- Upgrade in this order: record, back up, pin, pull, `up -d --wait`. Roll back with a revert.
- Prefer update **proposals** that go through CI over tools that update containers behind your back.
- Clean up from harmless to dangerous, filter by age, and delete volumes only by name.
- Everything except the volumes should be reproducible from Git, a registry and a secret store.
