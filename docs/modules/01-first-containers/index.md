# Module 01 · Your First Containers

> Run a web server, a database and a Linux shell without installing any of them, and know exactly what
> to do when one of them stops.

## What you'll learn

- What a container really is, and why it is not a small virtual machine.
- How **images**, **containers** and **registries** relate, and how to read a name such as `postgres:17-alpine`.
- The `docker run` flags you will use every week: `-d`, `--name`, `--rm`, `-it`, `-p`, `-e` and `-v`.
- How to look inside a container with `logs`, `exec` and `inspect`, and what its exit code tells you.
- How to clean up without deleting something you wanted to keep.

## Why it matters

Most people first meet Docker as a line in a README: `docker run -d -p 5432:5432 -e ...`. It works, until
the port is taken, the container vanishes, or the disk fills up. Then every flag is a mystery.

This module removes the mystery. You will not write a Dockerfile yet. You will use images that other people
built, because running containers well is a skill of its own, and because everything later in the course
builds on it: Compose files, CI pipelines and Kubernetes manifests are all ways of writing down what you
are about to do by hand.

## Lessons

| # | Lesson | In one line |
| --- | --- | --- |
| 1 | [What a container is (and is not)](/modules/01-first-containers/01-what-is-a-container) | A normal process behind a fence, compared with a virtual machine |
| 2 | [Images, containers & registries](/modules/01-first-containers/02-images-and-registries) | Three nouns, image names, tags, digests and layers |
| 3 | [docker run, flag by flag](/modules/01-first-containers/03-docker-run) | The flags that matter, and how to find out what an image expects |
| 4 | [Lifecycle, logs, exec & cleanup](/modules/01-first-containers/04-inspect-and-clean-up) | From created to removed, with exit codes and safe cleanup |
| 🧪 | [Lab: run, break and explore containers](/modules/01-first-containers/lab) | Practice all of it, including three containers that refuse to stay up |

## Prerequisites

- A working Docker installation: `docker run --rm hello-world` prints its greeting.
  See [Set up your environment](/start/setup).
- [The Docker mental model](/start/mental-model) is a helpful 15-minute read.
- No Docker experience.

## The lab

You will serve a web page with nginx, change it from inside the container, and watch the change disappear
when the container is replaced. Then you will explore a throwaway Linux shell, start Postgres and Redis with
one command each, and work out why three containers exit immediately.
[Start the lab →](/modules/01-first-containers/lab)
