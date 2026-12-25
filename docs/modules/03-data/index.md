# Module 03 · Data & Volumes

> Containers are disposable. Your data is not. Learn where files go when a container writes them, and
> how to keep the ones that matter.

## What you'll learn

- Why a file written inside a container disappears when the container is replaced, and how the
  **writable layer** and **copy-on-write** explain it.
- How to keep data in a **named volume**, and what to do about the anonymous ones you never asked for.
- When a **bind mount** is the better choice, how it can hide files that were in the image, and why it
  behaves differently on Windows, macOS and Linux.
- How to read a `Permission denied` on a mount: it is nearly always about numeric user ids.
- How to run a database in a container, back it up in two different ways, and test the restore.

## Why it matters

In the previous modules you replaced containers freely: stop, remove, run a new one. That habit is
what makes Docker pleasant to work with, and it is also how people delete their first database. A
`docker rm` after an image upgrade, and three weeks of test data are gone.

The fix is one flag. Knowing *which* flag, on *which* path, and how to check that it worked before
you need it, is what this module is about. The same knowledge carries straight into Compose
([module 05](/modules/05-compose/)) and Kubernetes, where only the names of things change.

## Lessons

| # | Lesson | In one line |
| --- | --- | --- |
| 1 | [The writable layer & named volumes](/modules/03-data/01-volumes) | Where container writes go, and how a volume outlives them |
| 2 | [Bind mounts, tmpfs & permissions](/modules/03-data/02-bind-mounts) | Host folders inside containers, what they hide, and who may write |
| 3 | [Databases, backups & restores](/modules/03-data/03-databases-and-backups) | Postgres that survives, dumps, cold copies and version upgrades |
| 🧪 | [Lab: a database that survives](/modules/03-data/lab) | Lose data, keep data, back it up, restore it, fix a permission error |

## Prerequisites

- [Module 01](/modules/01-first-containers/): you can run, inspect and remove containers.
- [Module 02](/modules/02-building-images/): you know that an image is a stack of read-only layers.
- Helpful but not required: having typed a `SELECT` before. The lab gives you every query.

## The lab

You will run Postgres without a volume and lose the data, then run it with one and replace the
container without losing a row. You will take a dump and restore it into a second database, archive a
whole volume with `tar`, serve a website straight from a folder on your machine, and repair a
container that is not allowed to write to its own volume.
[Start the lab →](/modules/03-data/lab)
