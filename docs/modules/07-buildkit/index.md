# Module 07 · BuildKit & Buildx

> Get to know the engine behind `docker build`, and use it for faster builds, safe secrets, images for every CPU and
> whole sets of images at once.

## What you'll learn

- How **BuildKit** turns a Dockerfile into a graph, what it runs in parallel, and how to read its output.
- The difference between the **layer cache** and **cache mounts**, and why you want both.
- How to use a token during a build **without leaving it in the image**, and how to show that the usual way leaks.
- How to get **files** out of a build instead of an image.
- How one tag can work on Intel and ARM machines, and three ways to build such **multi-platform** images.
- How **Bake** replaces a shell script full of `docker build` commands.

## Why it matters

Builds are the part of Docker that you wait for most often. A team with ten developers and a six-minute image build loses
hours every week, and usually most of those minutes go to downloading the same packages again.

Builds are also where secrets escape. A private package registry needs a token, somebody passes it as a build argument, and from
then on everyone who can pull the image can read it. BuildKit has a proper solution to both problems. It has been
the default builder for years, so you already have it. You only need to know what to ask for.

## Lessons

| # | Lesson | In one line |
| --- | --- | --- |
| 1 | [How BuildKit builds: graphs & cache mounts](/modules/07-buildkit/01-buildkit) | What happens after you press Enter, and how to make it faster |
| 2 | [Build secrets, contexts & outputs](/modules/07-buildkit/02-secrets-and-outputs) | What goes into a build and what comes out, under control |
| 3 | [Multi-platform images](/modules/07-buildkit/03-multi-platform) | One tag for Intel servers, ARM servers and Apple laptops |
| 4 | [Many images, one command: Bake](/modules/07-buildkit/04-bake) | A build file for your builds, plus shared caches |
| 🧪 | [Lab: faster, safer builds](/modules/07-buildkit/lab) | Cache, secret, artefact and Bake in one small project |

## Prerequisites

- [Module 06 · Production Dockerfiles](/modules/06-production-dockerfiles/), above all
  [multi-stage builds](/modules/06-production-dockerfiles/01-multi-stage).
- [Layers & the build cache](/modules/02-building-images/02-layers-and-cache) from module 02.

## The lab

Two small services share a repository. You will prove that a cache mount works by installing packages with the network switched
off, find a leaked token with one command, fix the leak, write build results to a folder, and build both images with
`docker buildx bake`. [Start the lab →](/modules/07-buildkit/lab)
