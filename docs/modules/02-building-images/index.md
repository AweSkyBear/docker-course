# Module 02 · Building Images

> Go from an empty Dockerfile to an image in a registry, with builds that take seconds because you know
> how the cache decides.

## What you'll learn

- How to write a **Dockerfile** with the six instructions that cover most needs.
- What the **build context** is, and how `.dockerignore` keeps junk and private files out of your image.
- How **layers** and the **build cache** work, and why the order of two lines can save minutes a day.
- The difference between `CMD` and `ENTRYPOINT`, and between `ARG` and `ENV`.
- How to **tag** and **push** an image, and why `latest` is a trap.

## Why it matters

In [Module 01](/modules/01-first-containers/) you ran software that other people had packaged. Now you package your
own. That is the point at which Docker changes how a team works: a new colleague needs one command instead of a page of
instructions, the tests run in the environment that you will deploy, and an old version can be started again at any time.

A first Dockerfile takes ten minutes. A *good* one takes an understanding of layers and caching. Without it, builds
become slower each month, images grow, and secrets end up in places where they do not belong. This module covers
both. [Module 06](/modules/06-production-dockerfiles/) then makes the result ready for production.

## Lessons

| # | Lesson | In one line |
| --- | --- | --- |
| 1 | [Your first Dockerfile](/modules/02-building-images/01-first-dockerfile) | Six instructions, the build context, and a running app |
| 2 | [Layers & the build cache](/modules/02-building-images/02-layers-and-cache) | Why order matters, and why deleting does not shrink |
| 3 | [CMD, ENTRYPOINT, ENV & ARG](/modules/02-building-images/03-cmd-entrypoint-env) | What starts, and how it is configured |
| 4 | [Tagging & pushing images](/modules/02-building-images/04-tags-and-pushing) | Names, versions, registries and digests |
| 🧪 | [Lab: containerize a web app](/modules/02-building-images/lab) | Package a small app, speed up its build, push it and pull it back |

## Prerequisites

- [Module 01](/modules/01-first-containers/): you can run a container, read its logs and remove it.
- A text editor. The examples use a small JavaScript server, but you do not need to know Node.

## The lab

You get the *quote board*, a small web app without a Dockerfile. You will write one, notice that every small edit costs
you five seconds, and fix that by moving two lines. Then you configure the same image in two different ways and push it to
a registry that runs in a container on your own machine.
[Start the lab →](/modules/02-building-images/lab)
