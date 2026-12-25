# Ship it & production checklist

> After this lesson you can put Dockyard on a real server with HTTPS, backups and a tested way back, and you can say
> what is still missing.

## Why it matters

`node check.mjs` is green. That proves the stack works on a machine that already had Docker, with secrets that were created a
second earlier and a database that was empty. A server differs in all the boring ways: it reboots, its disk fills, its
certificate expires, someone deploys on a Friday, and the data has been there for a year.

Shipping is not the moment the page loads. It is having an answer to "what happens when …?" for the handful of things
that will certainly happen.

## Prepare the server

Any small Linux VM works. 1 GB of memory is enough, because the images are built in CI and never on the server.

1. Install Docker Engine from Docker's own package repository, following the
   [official instructions](https://docs.docker.com/engine/install/). The package in the distribution's repository is
   often old.
2. Open only the ports 22, 80 and 443, preferably in the provider's firewall, outside the machine.
3. Turn on automatic security updates of the operating system.
4. Log in to the registry with a token that can only read packages: `docker login ghcr.io`.

::: warning Published ports and the host firewall
Docker writes its own iptables rules, and traffic to published ports does not pass through the rules of `ufw`. A port
published on `0.0.0.0` can be open to the internet although `ufw status` says otherwise. Dockyard publishes on `127.0.0.1` by
default for this reason. See [Ports, localhost & publishing](/modules/04-networking/01-ports-and-localhost).
:::

The server needs only a handful of files: the two Compose files, `scripts/`, `.env.prod` and the secrets. No source code, no
Dockerfile.

```bash
mkdir -p secrets/prod
openssl rand -hex 24 > secrets/prod/db_password.txt
openssl rand -hex 24 > secrets/prod/admin_token.txt
chmod 700 secrets && chmod 444 secrets/prod/*.txt
cp .env.prod.example .env.prod      # set REGISTRY
```

Store a copy of both secrets in your password manager. A backup of the database does not contain them.

## HTTPS in front

Dockyard speaks plain HTTP on `127.0.0.1:8080`. The admin token must never cross the internet that way, so something has to
terminate TLS. The least effort is [Caddy](https://caddyserver.com/docs/), which obtains and renews certificates by itself.
Installed on the host, it needs one block in its `Caddyfile`:

```text
status.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

The DNS record must point to the server, and the ports 80 and 443 must be reachable from outside, before Caddy can get a
certificate.

| Option | Choose it when | Trade-off |
| --- | --- | --- |
| Caddy on the host | One server, a few sites | One more thing to update outside Docker |
| Caddy or Traefik as a container | Everything should be in Compose | Needs a volume for the certificates. Traefik also wants the Docker socket, which equals root on the host |
| Load balancer or tunnel of a provider | You already use one | TLS ends at the provider, which can read the traffic |

## The first deployment

```bash
sh scripts/deploy.sh 3f9c2d1e...    # the full commit SHA from the CI run
```

The script pulls, starts and waits. Afterwards check from **outside**, not from the server:

```bash
curl -i https://status.example.com/api/monitors
curl -i -X POST https://status.example.com/api/monitors -d '{"url":"https://example.com"}'
```

The first request must answer 200, the second 401. The second one matters more.

## Backups that count

`scripts/backup.sh` writes a compressed dump and verifies that its table of contents can be read. The deploy script calls it
before every change. Three things remain for you.

**Run it on a schedule.** With cron on the host, every night at 03:15 (run the script once by hand first, it creates the folder):

```text
15 3 * * * cd /srv/dockyard && sh scripts/backup.sh >> backups/backup.log 2>&1
```

**Get it off the machine.** A backup on the same disk does not survive the failure you need it for. Copy the folder to object
storage or another server, ideally with credentials that can add files but not delete them.

**Restore it.** Once a month, load the newest dump into a throwaway database. An untested backup is a hope:

```bash
docker run -d --name restore-test -e POSTGRES_PASSWORD=x postgres:17-alpine
sleep 10
docker exec -i restore-test pg_restore -U postgres -d postgres --no-owner < backups/dockyard-20261225T192706Z.dump
docker exec restore-test psql -U postgres -c "SELECT count(*), max(checked_at) FROM checks"
docker rm -f -v restore-test
```

`max(checked_at)` tells you how much you would really lose.

## Rollback and the schema

Going back is `deploy.sh <old tag>`. The script does the same by itself when a new version does not become healthy. In both
cases it changes the code and leaves the data alone, so the old code meets the new schema. This only works if migrations
follow the **expand and contract** pattern:

| Release | Migration | Code |
| --- | --- | --- |
| 1, expand | Add the column `label`, nullable | Writes `name` and `label`, reads `name` |
| 2, switch | Copy old values | Reads `label` |
| 3, contract | Drop `name` | Knows only `label` |

After each release, the previous version still runs. Renaming a column in one step is shorter, and it makes your rollback
useless at the moment you need it.

A health check also has limits. It notices a version that does not start. It does not notice one that starts and stores wrong
results. Look at the page and the logs after every deployment.

## Keeping it up to date

Containers do not update themselves, and an image that was free of known vulnerabilities in January is not in June.

- **Your images.** Rebuild them on a schedule even if the code has not changed, so that they pick up a patched base image. Add a
  weekly `schedule:` trigger to the workflow, or let Renovate or Dependabot open pull requests.
- **PostgreSQL and Redis.** `deploy.sh` pulls, so every deployment brings the newest `17-alpine`. Minor versions are safe
  to swap. A new **major** version of PostgreSQL cannot read the old data directory: dump, create a new volume, restore.
- **Disk.** Each release leaves an old image behind. Keep the last few for rollbacks and remove older ones by name with
  `docker image rm`. See [disk hygiene](/modules/11-operations/04-reliability-and-disk).

## Production checklist

**Image**

- [ ] Multi-stage, non-root, no compiler or tests in the final stage
- [ ] Nothing secret in any layer: `docker history --no-trunc` shows nothing you would not publish
- [ ] Tagged with a commit SHA, and the running version is visible (`/healthz`)
- [ ] Scanned in CI, and somebody reads the result

**Runtime**

- [ ] Read-only root filesystem, `cap_drop: [ALL]`, `no-new-privileges`
- [ ] Limits for memory, CPU and processes on every container
- [ ] Log rotation configured
- [ ] Restart policy set, and the stack has survived a real reboot
- [ ] Clean exit on SIGTERM: no exit code 137 in `docker compose ps -a` after a stop

**Network**

- [ ] Only the TLS terminator is reachable from the internet, verified with a scan from outside
- [ ] Databases publish no port
- [ ] No container mounts the Docker socket

**Data and secrets**

- [ ] Automatic backups, copied off the host, and restored at least once
- [ ] Secrets are files with strict permissions, not in git and not in `docker inspect`
- [ ] You know the steps for changing the password and the token

**People**

- [ ] Someone gets a message when the board itself is down, sent by a system that does not run on this server
- [ ] Deploying and rolling back is written down, and a second person has done it

## What this design does not do

Every project has edges. These are Dockyard's:

- **One host.** If the server is gone, so is the board, exactly when people look at it. A small free external monitor on
  the board itself closes the worst part of this gap.
- **One location.** "Down" means "not reachable from my server".
- **One shared token.** There are no users and no record of who removed what.
- **No alerts.** It shows problems, it does not call anyone.
- **Short interruptions.** Compose recreates a container by stopping the old one first. Expect a few seconds of errors per
  deployment. If that is not acceptable, you need [rolling updates](/modules/12-orchestration/03-rollouts-and-probes).

## ▶ Walkthrough

<SequencePlayer
  title="A bad release on a Friday afternoon"
  :actors="[
    { id: 'you', label: 'You', icon: '🧑‍💻' },
    { id: 'script', label: 'deploy.sh', icon: '📜' },
    { id: 'registry', label: 'Registry', icon: '📦' },
    { id: 'stack', label: 'Stack', icon: '🐳' },
  ]"
  :steps="[
    { from: 'you', to: 'script', label: 'deploy.sh v3', say: 'Version 3 passed the tests, but it reads a variable that is missing on the server.' },
    { from: 'script', to: 'registry', label: 'pull v3', say: 'The images are downloaded first. The running version 2 has not been touched, so a registry problem would be harmless.' },
    { from: 'script', to: 'stack', label: 'pg_dump', say: 'Next comes a verified backup, before any migration can run.' },
    { from: 'script', to: 'stack', label: 'up -d --wait with v3', say: 'Compose runs the migration and replaces the containers. The interruption begins here.' },
    { from: 'stack', to: 'stack', label: 'api crashes at startup', kind: 'error', say: 'The new api exits at once. The restart policy starts it again, and it exits again.' },
    { from: 'stack', to: 'script', label: 'unhealthy: exit code 1', kind: 'error', say: 'The health check never succeeds, so the wait ends with an error instead of a false success.' },
    { from: 'script', to: 'you', label: 'last 30 log lines of v3', kind: 'res', say: 'The script prints the logs now, because the containers that wrote them are about to be replaced.' },
    { from: 'script', to: 'stack', label: 'up -d --wait with v2', say: 'It starts the previous tag. Those images are still on the server.' },
    { from: 'stack', to: 'script', label: 'healthy', kind: 'res', say: 'Version 2 runs on the migrated schema, because the migration only added things.' },
    { from: 'script', to: 'you', label: 'exit 1: v3 not deployed', kind: 'res', say: 'The script still ends with an error. The board works, and you can look for the cause without pressure.' },
  ]"
/>

## Common pitfalls

::: warning Building on the server
It needs the source code, build tools, memory and time on the machine that serves your users, and the result is an image nobody
has tested. Build in CI, pull on the server.
:::

::: warning Deploying `latest` or `main`
Both move. After a reboot or a pull you may run something else than yesterday, and "go back to the previous one" has no meaning.
:::

::: warning `docker compose down -v` out of habit
In development `-v` is a handy reset. On the server it deletes the database. The scripts never use it, and neither should your
muscle memory.
:::

::: warning Monitoring only from inside
If the only monitor of your sites runs on the same server as your sites, a dead server is perfectly silent.
:::

## Where to go next

- **Alerts.** Let the worker send a webhook when a monitor changes state. Think about the timeout, the retries, and the fact that the
  webhook URL is another user-supplied address.
- **Metrics.** Add a `/metrics` endpoint, with Prometheus and Grafana behind a Compose profile. See
  [limits & metrics](/modules/11-operations/02-limits-and-metrics).
- **Two locations.** Run a second worker on another machine. How does it reach the database safely?
- **Signed images.** Sign in CI and verify before deploying. See [supply chain](/modules/10-security/04-supply-chain).
- **Your own project.** The best next step. Take something you already run and work through the same milestones.

## Quiz

<Quiz :questions="[
  { q: 'Why does the deploy script pull before it creates the backup and touches the stack?', options: ['Pulling is faster on an idle server', 'If the image is missing or the registry is down, the running version is not affected', 'The backup needs the new image', 'Compose refuses to pull while containers run'], answer: 1, explain: 'Everything that can fail without consequences comes first.' },
  { q: 'After a rollback, the database contains a new column that the old code does not know. Is that a problem?', options: ['Yes, PostgreSQL rejects old clients', 'Yes, the volume must be restored first', 'No, because containers ignore the schema', 'No, if the column is optional, as in the expand step'], answer: 3, explain: 'Additive changes are invisible to old code. Renaming or dropping columns is what breaks a rollback.' },
  { q: 'Which backup would you trust?', options: ['A nightly dump on the same disk', 'A snapshot of the running data directory made with cp', 'A dump on another machine that was restored last month', 'The named volume, because it survives docker compose down'], answer: 2, explain: 'It survives the loss of the server, and somebody has proved that it can be restored.' },
  { q: 'The image has not changed for six months and works. What is the risk?', options: ['The base image and packages in it now have known vulnerabilities', 'Docker deletes old images automatically', 'The tag expires in the registry', 'Containers slow down with age'], answer: 0, explain: 'Nothing changes in the image, but knowledge about its contents does. Rebuild regularly to pick up fixes.' },
]" />

## Key takeaways

- The server gets **images and configuration**, never source code or build tools.
- TLS terminates in front of the proxy. Everything else listens on loopback or not at all.
- A backup exists once it is **on another machine** and has been **restored**.
- Rollbacks need immutable tags **and** migrations that the previous version can live with.
- Rebuild regularly. An unchanged image still collects known vulnerabilities.
- Know the limits of one host with Compose, and write them down. For many systems they are perfectly acceptable.

You have reached the end of the course. The [reference section](/reference/) stays useful from here on, and the
[progress page](/progress) shows whether you skipped anything.
