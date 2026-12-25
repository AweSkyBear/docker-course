# SPEC — Reference section

Parent: [../../SPEC.md](../../SPEC.md) · Authoring rules: [../SPEC.md](../SPEC.md)

Quick-lookup material for during and after the course. No walkthroughs or quizzes.

| File | Content |
| --- | --- |
| `index.md` | What is here and when to use it |
| `decision-guides.md` | Tables of situation → recommendation → lesson: storage, CMD/ENTRYPOINT, base image, network mode, platform, config and secrets, build cache backend, restart policy, tags |
| `cheatsheets.md` | CLI by task, `docker run` flags, Dockerfile instructions, Compose keys, buildx/bake, inspect recipes, cleanup, kubectl, a production Dockerfile and Compose skeleton to copy |
| `troubleshooting.md` | By symptom: literal message → cause → fix, at least 20 entries |
| `glossary.md` | 80+ terms A–Z, one or two lines each, linked to a lesson |
| `resources.md` | Stable, well-known URLs only |

## Rules
- Go templates only in fenced blocks: `{{` in prose or inline code breaks the Vue build.
- Never recommend `docker system prune -a --volumes`. Say what each cleanup command deletes.
- Links only to slugs in `docs/.vitepress/course.ts`.
