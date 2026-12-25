# Module 08 · Containers in CI/CD

> Let a machine test, build and publish your images, and deploy exactly the image that was tested, with a way back if
> something goes wrong.

## What you'll learn

- How to test against a **real database** in a container instead of a mock, quickly and without leftovers.
- How to write a **GitHub Actions** workflow that builds, caches, tags and publishes images, with no more permissions than it needs.
- How to **tag** images so that you can trace every running container back to a commit.
- What **"build once, promote by digest"** means, and why rebuilding for production is a mistake.
- How to **deploy** to a single server with Compose, check the result, and **roll back** in seconds.

## Why it matters

So far, you have built images on your own computer. For learning that is fine. For a team it has consequences: the image depends on whoever built it,
the tests ran "I think so", and nobody can say which commit is running in production.

A pipeline turns this into a routine. Every change takes the same route: tests, one build, one publication, one deployment. The image is
the ideal package for it, because it contains everything the app needs. What passed the tests is, byte for byte, what runs in production.

## Lessons

| # | Lesson | In one line |
| --- | --- | --- |
| 1 | [Testing with containers](/modules/08-cicd/01-testing-with-containers) | Real dependencies for your tests, started and thrown away on demand |
| 2 | [Building images in GitHub Actions](/modules/08-cicd/02-github-actions) | A complete workflow, line by line |
| 3 | [Tags, promotion & deploying to a server](/modules/08-cicd/03-release-and-deploy) | From a finished image to a safe release, and back again |
| 🧪 | [Lab: a build, test and release pipeline](/modules/08-cicd/lab) | The whole route on your own machine, including a failed release |

## Prerequisites

- [Module 05 · Docker Compose](/modules/05-compose/), especially [startup order and health checks](/modules/05-compose/02-startup-and-health).
- [Module 06 · Production Dockerfiles](/modules/06-production-dockerfiles/).
- Helpful: [Module 07 · BuildKit & Buildx](/modules/07-buildkit/), for caching and multi-platform builds.
- A GitHub account if you want to try the workflow for real. The lab itself runs entirely locally.

## The lab

You run a small orders API through a complete pipeline: unit tests while building, integration tests against Postgres, a push to a registry on your
machine, and a deployment by digest. Then you release a broken version on purpose and watch the pipeline return to the previous one.
[Start the lab →](/modules/08-cicd/lab)
