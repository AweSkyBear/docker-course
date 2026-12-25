# SPEC — Module 00: Start Here

Parent: [../../SPEC.md](../../SPEC.md) · Authoring rules: [../SPEC.md](../SPEC.md)

## Objectives
The learner knows how the course works, has a working Docker installation (or a Codespace) that they
can verify themselves, and has one mental model that every later module hangs off.

## Pages
| File | Must cover | Walkthrough |
| --- | --- | --- |
| `index.md` | Who it is for; outcomes per level; how lessons work; demo player and demo quiz; `<CourseProgress compact />`; schedule based on the minutes in `course.ts`; getting help | How a walkthrough works (demo) |
| `setup.md` | Docker Desktop on Windows (WSL 2) and macOS, OrbStack, Linux Engine + Compose plugin, Podman; licensing; Codespaces; optional Node 24; VS Code Container Tools; verification table; troubleshooting | `docker run hello-world` |
| `mental-model.md` | Recipe → image → container → registry; client and daemon; the boxes, each pointing to its module; replace, don't repair; what Docker does not solve | From source code to another machine |

`setup.md` and `mental-model.md` follow the lesson template. `index.md` is a welcome page. There is no lab.

## Acceptance
- Commands are accurate for Windows, macOS and Linux, and shell differences are pointed out.
- No Docker knowledge is assumed. Every term is explained where it first appears.
- Licence terms, quotas and version numbers are worded so that they age well, with a link to the source.
