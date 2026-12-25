# Module 05 · Docker Compose

> Describe a whole environment in one file and start it with one command. Then bend that file to suit
> development, testing and debugging without copying it.

## What you'll learn

- How a `compose.yaml` maps onto the `docker run`, `network` and `volume` commands you already know.
- How to start things **in the right order**: health checks, dependencies and one-off jobs such as
  migrations.
- How configuration gets into containers, which value wins, and how to use **profiles** and **override
  files** instead of near-identical copies.
- How to develop inside containers comfortably: synced files, automatic restarts, a debugger, sample
  data and a clean reset.

## Why it matters

At the end of the last module you started four containers with about ten commands. The order mattered,
one forgotten flag led to a 502, and none of it was written down anywhere except in your shell
history. Now imagine explaining that to a new colleague.

With Compose, the setup is a file in the repository. It is reviewed like code, and it is the same for
everybody. "How do I run this?" gets the answer `docker compose up`. You also use the same file in CI
([module 08](/modules/08-cicd/)), and for a small application on one server it can carry you into
production.

## Lessons

| # | Lesson | In one line |
| --- | --- | --- |
| 1 | [From docker run to compose.yaml](/modules/05-compose/01-compose-basics) | Services, networks and volumes in YAML, and the commands to drive them |
| 2 | [Startup order & health checks](/modules/05-compose/02-startup-and-health) | "Running" is not "ready": health checks, conditions and migrations |
| 3 | [Config, profiles & multiple files](/modules/05-compose/03-config-and-profiles) | Which variable wins, optional services, and overrides that merge |
| 4 | [The development loop: watch & debug](/modules/05-compose/04-dev-loop) | Save a file and see it, set a breakpoint, reset the database |
| 🧪 | [Lab: a full-stack dev environment](/modules/05-compose/lab) | A guestbook with nginx, Node, Postgres and Redis, from one command |

## Prerequisites

- [Module 02](/modules/02-building-images/): you can build an image and know why
  `package-lock.json` is copied first.
- [Module 03](/modules/03-data/): named volumes and bind mounts.
- [Module 04](/modules/04-networking/): names instead of `localhost`, and what a reverse proxy does.
- Compose v2: `docker compose version` prints a version. (The old `docker-compose` with a hyphen is
  no longer maintained.)

## The lab

You will run *Guestbook*: a static page behind nginx, a Node API, Postgres, a migration job and a page
counter in Redis. You will start it, stop parts of it on purpose, edit code and watch it reload, open a
database browser only when you need it, and attach a debugger.
[Start the lab →](/modules/05-compose/lab)
