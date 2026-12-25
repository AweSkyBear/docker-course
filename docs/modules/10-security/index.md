# Module 10 · Container Security

> Know what an attacker can do with your container, take most of it away, and prove what you ship.

## What you'll learn

- A **threat model** for containers: who attacks, from where, and which settings hand over the host.
- **Least privilege**: non-root users, read-only filesystems, dropped capabilities, seccomp and private networks,
  including what each of them breaks.
- **Secrets** that do not end up in `docker inspect`, logs or image layers, and how to rotate them.
- A **supply chain** you can check: scanning with triage, SBOMs, provenance and signatures.

## Why it matters

Containers feel like a sandbox, so it is tempting to stop thinking there. But the default settings are a compromise: made
to run almost any image without complaints, not to resist somebody who has got in. By default your
app runs as root, may write to its own code, reaches every other container on its network and talks to the whole internet.

The good news is that the fix is mostly a dozen lines of Compose that you write once and reuse. Few topics in
this course give as much for as little work. The hard part is knowing *why* each line is there, so that you do not remove
it when something breaks at five in the afternoon.

## Lessons

| # | Lesson | In one line |
| --- | --- | --- |
| 1 | [The threat model & how escapes happen](/modules/10-security/01-threat-model) | Attackers, the shared kernel, and the settings that give everything away |
| 2 | [Least privilege at runtime](/modules/10-security/02-least-privilege) | A hardening template, line by line |
| 3 | [Secrets that stay secret](/modules/10-security/03-secrets) | Files instead of variables, and rotation instead of hope |
| 4 | [Scanning, SBOMs, provenance & signing](/modules/10-security/04-supply-chain) | What is in the image, and who says so |
| 🧪 | [Lab: harden a container](/modules/10-security/lab) | From a stack that gives away the host to an audit without findings |

## Prerequisites

- [Module 06 · Production Dockerfiles](/modules/06-production-dockerfiles/): non-root images and small bases.
- [Module 09 · Container Internals](/modules/09-internals/): namespaces, capabilities and layers. Lesson 1 builds directly on it.
- Compose basics from [module 05](/modules/05-compose/).

## The lab

You get a stack with a web service and a cache. It works, and it mounts the Docker socket, runs as root and keeps its key in
an environment variable. An audit script lists the problems. You fix them one at a time, see what breaks, and finally attack
your own result through a deliberate bug in the app. [Start the lab →](/modules/10-security/lab)
