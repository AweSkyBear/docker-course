# Module 06 · Production Dockerfiles

> Turn a Dockerfile that merely works into one that builds quickly, ships only what it needs, runs without
> root and stops cleanly when asked.

## What you'll learn

- How **multi-stage builds** keep compilers, dev dependencies and source code out of the image you ship.
- How to pick a **base image** on evidence rather than habit, and how to find out what makes an image big.
- Why `docker stop` sometimes takes ten seconds, what **PID 1** has to do with it, and how to drain requests properly.
- How to write a **health check** that tells the truth and does not need `curl`.
- Ready-to-adapt recipes for **Node, Python, Go, Java and static sites**, with the reason behind each line.

## Why it matters

In [module 02](/modules/02-building-images/) you wrote Dockerfiles that produce a working image. "Working" hides a lot.
An image can work and still be 1.5 GB, run as root, reinstall every dependency when you fix a typo, and cut off your
users' requests on every deploy. None of that shows up on your laptop. It shows up as slow pipelines, long
vulnerability reports and a burst of 502 errors at each release.

The good news is that the fixes are few and they repeat. Once you have seen the pattern in one language you can
read, and repair, almost any Dockerfile.

## Lessons

| # | Lesson | In one line |
| --- | --- | --- |
| 1 | [Multi-stage builds](/modules/06-production-dockerfiles/01-multi-stage) | Build in one image, ship another, and run tests in a third |
| 2 | [Choosing a base image & shrinking it](/modules/06-production-dockerfiles/02-base-images) | Debian, slim, Alpine, distroless or scratch, and how to measure |
| 3 | [PID 1, signals & health checks](/modules/06-production-dockerfiles/03-signals-and-health) | Start cleanly, report honestly, stop gracefully |
| 4 | [Recipes: Node, Python, Go, Java & static sites](/modules/06-production-dockerfiles/04-recipes-by-language) | Five idiomatic Dockerfiles, explained |
| 🧪 | [Lab: from naive to production image](/modules/06-production-dockerfiles/lab) | Same app, two Dockerfiles, measured side by side |

## Prerequisites

- [Module 02 · Building Images](/modules/02-building-images/), especially
  [layers and the build cache](/modules/02-building-images/02-layers-and-cache) and
  [CMD, ENTRYPOINT, ENV & ARG](/modules/02-building-images/03-cmd-entrypoint-env).
- Compose is not required for this module.

## The lab

You get a small TypeScript API with two Dockerfiles. The naive one looks reasonable and has five problems. You will
measure each problem, from image size to a ten-second shutdown, then compare it with the production version and
repair the naive one yourself. [Start the lab →](/modules/06-production-dockerfiles/lab)
