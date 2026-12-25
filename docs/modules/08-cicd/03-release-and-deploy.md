# Tags, promotion & deploying to a server

> After this lesson you can release an image so that everyone knows what is running, deploy it to a server with Compose,
> notice a bad release automatically, and return to the previous one within seconds.

## Why it matters

Friday, 4 p.m. The new version is live and orders are failing. "Go back to the old one!" Which one was that? The server runs
`shop:latest`, and so did the previous version. Somebody checks out an older commit and builds it again. The build takes
eight minutes and fetches a base image that has changed in the meantime. What goes live at 4:20 p.m. is not the old
version but a third one that nobody has ever tested.

Nothing in this story is a Docker problem. What was missing is an answer to three questions: *What* is running? *Is it what
we tested?* *How do we get back?*

## Build once, promote everywhere

The most important rule fits in one sentence: **an image is built once, and exactly this image passes through all
environments.** Test, staging and production differ in their *configuration*, never in the image.

A rebuild for production looks harmless, since it is the same commit. But the base image may have been updated, a package
without a fixed version may be newer, a download may have changed. The result is a different image, and your tests were run
on the other one.

It follows that nothing specific to an environment may be in the image: no addresses, no passwords, no
`NODE_ENV=staging`. All of that comes from outside when the container starts.

::: tip 🌉 Bridge
A published npm package works the same way. You do not build version 1.4.2 again for each user. It is published once, never
changed, and everybody installs the same archive. *Promotion* only means that a further environment starts using it.
:::

## Tags for people, digests for machines

A **tag** is a movable label. A **digest** is the hash of the content and can never refer to anything else. You need both:

| Reference | Meaning | Suitable for |
| --- | --- | --- |
| `app:sha-1a2b3c4` | The build of this commit | Tracing an image back to the code |
| `app:1.4.2` | A release | People, release notes, customers |
| `app:1.4` | The newest patch release of 1.4 | Users who want patches automatically |
| `app:main` | The newest state of the main branch | A test environment |
| `app:latest` | Whatever was pushed last under this name | Quick local experiments |
| `app@sha256:…` | Exactly this content, for all time | **Deployments** |

A scheme that has proved itself:

1. Every build on `main` gets the tag `sha-<commit>`.
2. For a release, the **existing** image gets an additional tag, `1.4.2`. Nothing is built.
3. Deployments use the **digest**. The tag appears next to it for people.

Never overwrite `sha-…` and full version tags. Some registries can enforce this ("immutable tags"). If you find a mistake in
1.4.2, release 1.4.3.

You add a tag without downloading or building anything:

```bash
docker buildx imagetools create --prefer-index=false -t ghcr.io/acme/app:1.4.2 ghcr.io/acme/app@sha256:DIGEST
```

This happens entirely in the registry. `--prefer-index=false` makes sure that a single-platform image is copied unchanged and
keeps its digest.

The lesson on [GitHub Actions](/modules/08-cicd/02-github-actions) uses a simpler version: a Git tag starts the workflow again
and builds with the cache. That is convenient, but strictly speaking it is a second build. If you take the rule seriously,
let the release workflow only add the tag.

### Which commit is running?

Write the commit into the image, as a label and, if you like, as a variable that your app shows at `/version`:

```dockerfile
ARG REVISION=dev
ENV REVISION=$REVISION
LABEL org.opencontainers.image.revision=$REVISION
```

Place these lines at the end of the Dockerfile, because the value changes with every commit and invalidates everything after it.

```bash
docker inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' CONTAINER
```

### Cleaning up the registry

One image per commit adds up. Set a retention rule: keep all releases, keep `sha-` images for example for 30 or 90 days,
delete the rest. Two warnings. First, never delete what is running anywhere, or the version you would roll back to. Second, be
careful with "delete all images without a tag": the individual images of a
[multi-platform index](/modules/07-buildkit/03-multi-platform) have no tag of their own, and without them the tag no longer
works.

## Deploying to a server with Compose

For many projects, one server with Docker is enough. The server needs a Compose file that contains only `image:` and never
`build:`. It should not compile, and it needs no source code:

```yaml
services:
  migrate:
    image: ${API_IMAGE:?set API_IMAGE to an image reference with a digest}
    command: ['node', 'src/migrate.mjs']
    depends_on:
      db: { condition: service_healthy }

  api:
    image: ${API_IMAGE}
    depends_on:
      migrate: { condition: service_completed_successfully }
    restart: unless-stopped
```

The deployment itself is then a single command:

```bash
API_IMAGE=ghcr.io/acme/app@sha256:DIGEST docker compose -f compose.deploy.yaml up -d --wait --wait-timeout 90
```

`--wait` returns successfully only when all services are running and healthy. **That turns the health check into the
judge of your deployment.** Without `--wait`, the command reports success even if the app crashes a second later.

### How does the command get to the server?

| Method | How | Assessment |
| --- | --- | --- |
| SSH and a command | `ssh deploy@server 'cd /srv/app && docker compose up -d --wait'` | Simple and robust. The Compose file is on the server |
| Docker context | `docker context create prod --docker "host=ssh://deploy@server"`, then `docker --context prod compose …` | The Compose file stays with you or in CI. Nothing to copy |
| The server fetches | A small program on the server looks for new versions | No access from outside needed, but less control over the moment |

With a context, your local CLI talks to the Docker engine on the server through SSH. Note that Compose reads the
`compose.yaml` and `.env` files on *your* side, while bind mounts refer to paths on the *server*. And do not switch
permanently with `docker context use prod`, or your next `docker rm` will hit production. Name the context in each command.

One thing applies to all three: **whoever may use Docker on a server is effectively root there.** Create a separate user with a
separate SSH key for the deployment, and store the key as a secret of a protected GitHub *environment*, which can also require
an approval.

If the registry is private, the server has to log in once with `docker login`, using a token that can only read.

## Rolling back

A rollback is a deployment with an older digest. No Git, no build:

```bash
API_IMAGE=ghcr.io/acme/app@sha256:PREVIOUS docker compose -f compose.deploy.yaml up -d --wait
```

This takes seconds, because the image is usually still on the server. The condition is that you know the previous digest.
So keep a record: a file on the server, a commit in a deployment repository, or the history of GitHub environments. The
lab uses a small JSON file.

A pipeline can do this by itself: deploy, and if `--wait` fails, deploy the previous digest and report an error. That catches
releases that do not start. It does **not** catch a version that starts and calculates wrong prices. For that you need
monitoring, and a person who can roll back with one command.

**Practise it.** A rollback that has never been tried usually fails at the worst time.

## Zero downtime on one server

`docker compose up -d` stops the old container and then starts the new one. In between, for a few seconds, nobody answers.
For an internal tool or a small website this is perfectly acceptable. If it is not, there are several options:

- **Let the proxy bridge the gap.** With a [reverse proxy](/modules/04-networking/03-reverse-proxy) in front that repeats failed
  connection attempts for a few seconds, a short restart becomes a slow request instead of an error. Caddy, for example, has
  `lb_try_duration` for this. It is little effort for a large part of the benefit.
- **Blue/green.** Two services, `api-blue` and `api-green`, exist side by side. You start the new version, wait until it is
  healthy, switch the proxy, and stop the old one. Going back means switching again.
- **Scale up briefly.** Start a second container of the same service, wait until it is healthy, then remove the old one. The
  community plugin `docker-rollout` automates this. The service must not have a fixed host port or a `container_name`.
- **Swarm with one node.** Swarm mode is part of Docker and supports `update_config` with `order: start-first` and
  `failure_action: rollback`. More about it in [module 12](/modules/12-orchestration/01-why-orchestrate).

All variants except the first have the same precondition: for a short time, **both versions run at once** and use the same
database. Your app must also [shut down gracefully](/modules/06-production-dockerfiles/03-signals-and-health), otherwise you still lose
requests when the old container stops.

## Changing the database without losing the way back

An image can be rolled back in seconds. A database cannot. Suppose a release renames the column `name` to `full_name`. The
migration runs, the new version has a bug, you roll back, and the old version looks for a column that no longer exists.

The solution is called **expand/contract**: every migration must be compatible with the version *before* it. Instead of one
step you take several:

| Release | Migration | Code |
| --- | --- | --- |
| 1 · Expand | Add `full_name`, allow NULL | Writes both columns, reads the old one |
| 2 · Switch | Fill `full_name` for existing rows | Writes both, reads the new one |
| 3 · Contract | Drop `name` | Uses only the new one |

You can return from each release to the one before. Only step 3 is final, so give it some time.

In everyday terms: **adding is safe, removing and renaming is not.** A new table or a new column that may be NULL disturbs no
older version. Dropping, renaming, or a new `NOT NULL` without a default does. Remove things one release after the last
code that used them.

Run migrations as a separate step before the app starts, as in the Compose file above, and protect them with a lock if
several instances could start at once. "Down" migrations rarely help in production: they delete data that has been written since. A
migration forward that corrects the error is better. And before a risky one, make a
[backup](/modules/03-data/03-databases-and-backups).

## ▶ Walkthrough

<SequencePlayer
  title="A release that goes wrong, and the way back"
  :actors="[
    { id: 'ci', label: 'Pipeline', icon: '🤖' },
    { id: 'reg', label: 'Registry', icon: '📦' },
    { id: 'srv', label: 'Server', icon: '🖥️' },
    { id: 'app', label: 'api container', icon: '🟢' },
  ]"
  :steps="[
    { label: '1.4.1 is running', over: ['srv', 'app'], say: 'Version 1.4.1 is live. The pipeline has recorded its digest.' },
    { from: 'ci', to: 'reg', label: 'push sha-1a2b3c4', say: 'The tests have passed. The image is built once and pushed, and the registry returns its digest.' },
    { from: 'ci', to: 'srv', label: 'compose up --wait, new digest', say: 'The pipeline deploys exactly this digest, not a tag.' },
    { from: 'srv', to: 'reg', label: 'pull by digest', say: 'The server fetches the layers that it does not have yet.' },
    { from: 'srv', to: 'app', label: 'migrate, then start new version', say: 'First the migration runs. It only adds something, so the old version could still work with it. Then the new container starts.' },
    { from: 'app', to: 'srv', label: 'readyz: 503, unhealthy', kind: 'error', say: 'The new version does not become ready. After several failed checks, it counts as unhealthy.' },
    { from: 'srv', to: 'ci', label: 'exit 1', kind: 'error', say: 'Because of the wait option, the command fails, and the pipeline notices that something is wrong.' },
    { from: 'ci', to: 'srv', label: 'compose up --wait, old digest', say: 'It repeats the deployment with the recorded digest of 1.4.1. Nothing is built, and the image is still on the server.' },
    { from: 'app', to: 'srv', label: 'healthy', kind: 'res', say: 'The old version is running again. It gets along with the database, because the migration was compatible.' },
    { from: 'srv', to: 'ci', label: 'job red, service up', kind: 'res', say: 'The pipeline still ends with an error, so that someone looks into it. But the service works, and there is no hurry.' },
  ]"
/>

## Common pitfalls

::: warning Deploying latest
`docker compose up -d` with `image: app:latest` does not even fetch a new version if one with this name is already there.
And with `pull`, you do not know afterwards which version you got. Deploy a digest, or at least a tag that is never moved.
:::

::: warning Building separately for each environment
`docker build --build-arg ENV=production` creates an image that nobody has tested. Read such settings from environment
variables when the container starts.
:::

::: warning Deploying without --wait
`up -d` returns as soon as the containers have been started. An app that crashes because of a missing variable, and is
restarted again and again by `restart: unless-stopped`, looks like a success to the pipeline.
:::

::: warning Rolling back only the image
If the last release contained a migration that removes something, the old image does not fit the database. Check this *before*
the release: could the previous version work with the new schema?
:::

## Quiz

<Quiz :questions="[
  { q: 'Why should the image for production not be built again from the same commit?', options: ['Builds on production servers are slower', 'The result can differ from the image that was tested', 'Git allows only one build per commit', 'The registry rejects identical images'], answer: 1, explain: 'Base images, packages and downloads can change between two builds. Only the same digest guarantees the same content.' },
  { q: 'What does <code>--wait</code> add to <code>docker compose up -d</code>?', options: ['It waits for confirmation before starting', 'It delays the start until the old containers are gone', 'It keeps the old version until the new one is healthy', 'The command fails if services do not become healthy'], answer: 3, explain: 'This allows a pipeline to recognize a failed deployment. It does not prevent downtime: Compose still replaces the container first.' },
  { q: 'A release renames a database column. What is the problem with a rollback?', options: ['The old version expects a column that no longer exists', 'Postgres does not allow renaming', 'The old image was deleted by the migration', 'The rollback runs the migration a second time'], answer: 0, explain: 'The image goes back, the schema does not. With expand/contract, each version can work with the schema of its successor.' },
  { q: 'What is the right reference for a deployment?', options: ['<code>app:latest</code>', '<code>app:main</code>', '<code>app@sha256:…</code>', '<code>app:1.4</code>'], answer: 2, explain: 'A digest always refers to the same content. The other three can be moved.' },
  { q: 'You use <code>docker --context prod compose up -d</code> with a Docker context over SSH. Where do bind mount paths point to?', options: ['To folders on your computer', 'To folders on the server', 'To folders in the registry', 'They are copied to the server first'], answer: 1, explain: 'The Compose file is read on your side, but the containers run on the server, and so do their mounts.' },
]" />

## Key takeaways

- **Build once, promote by digest.** Environments differ in configuration, not in the image.
- Every build gets a tag with the **commit**, and releases get an additional **version tag**. Neither is ever overwritten.
- The server only runs images. `docker compose up -d --wait` makes the **health check** decide about success.
- A **rollback** is a deployment of the previous digest. Record digests, and practise it.
- With a proxy that retries, or with blue/green, a deployment on **one server** can work without visible downtime.
- Migrations follow **expand/contract**: add first, remove one release later, so that the way back stays open.
