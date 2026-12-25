# SPEC — Course site & authoring guide

Scope: everything under `docs/`. Parent: [../SPEC.md](../SPEC.md).

## 1. Platform

* VitePress 1.6, `cleanUrls`, local search. `**/SPEC.md` is excluded from the site.
* `docs/.vitepress/course.ts` is the **single source of truth** for modules and lessons: sidebar,
  lesson header, progress, "up next" are generated from it.
* Progress lives in `localStorage` (`docker-course-progress-v1`).
* `DOCS_BASE` sets the base path, `COURSE_REPO` the GitHub URL used by `<LabLink>`.

| Component | Purpose |
| --- | --- |
| `<SequencePlayer title :actors :steps />` | Animated, narrated sequence diagram |
| `<VideoEmbed id title author />` | Click-to-load YouTube |
| `<Quiz :questions />` | Multiple-choice quiz |
| `<LabLink lab="05-compose" :run="['docker compose up --build']" />` | Card with lab code + run commands |
| `<CourseProgress />` | Dashboard |

`LessonMeta` and `LessonFooter` are injected automatically: never add them in markdown.

## 2. Lesson template (exact section order)

````md
# Lesson title

> After this lesson you can … (one-sentence promise)

## Why it matters
A concrete developer situation: the pain first.

## <Concept sections>
Prose, runnable commands with expected output, tables.
::: tip 🌉 Bridge
Connect to something a developer already knows.
:::

## ▶ Walkthrough

<SequencePlayer
  title="docker run, step by step"
  :actors="[
    { id: 'cli', label: 'docker CLI', icon: '⌨️' },
    { id: 'daemon', label: 'dockerd', icon: '🐳' },
  ]"
  :steps="[
    { from: 'cli', to: 'daemon', label: 'run nginx', say: 'Plain-text caption, read aloud.' },
    { from: 'daemon', to: 'cli', label: 'container id', kind: 'res', say: 'Responses are dashed.' },
    { label: 'Container running', over: ['cli', 'daemon'], say: 'Notes span actors.' },
  ]"
/>

## 🎬 Watch   (optional)

<VideoEmbed id="VERIFIED" title="Exact title" author="Channel" />

## Common pitfalls
3–4 `::: warning Title` blocks.

## Quiz

<Quiz :questions="[
  { q: 'Question?', options: ['A', 'B', 'C', 'D'], answer: 1, explain: 'Why B.' },
]" />

## Key takeaways
- 4–6 bullets.
````

### Component rules (breaking these breaks the build)

* 2–5 actors, actor label ≤ 14 chars. 6–12 steps. Step label ≤ 38 chars. `kind`: `req` (default), `res`,
  `event`, `error`, `note`, `self`. `say` is plain text, 1–3 sentences.
* Inside `:steps`/`:questions` attributes: single-quoted strings, **no double quotes at all**, no
  apostrophes (write "it is"), **no blank lines** inside the tag, no backticks.
* Quiz strings may contain `<code>` HTML; write `&lt;` / `&gt;` for literal angle brackets.
  4–5 questions; **vary the position of the correct answer** and keep options of similar length.
* In prose outside code, `{{ }}` breaks Vue. Inline code containing `{{` (Go templates) must be in a
  fenced block (safe) or written `<code v-pre>…</code>`. Bare `<name>` in prose breaks too: use backticks.
* Links are site-absolute without `.md`: `/modules/03-data/01-volumes`. Only link to slugs in `course.ts`.

## 3. Videos

0–2 per lesson, optional. Every ID must pass `node scripts/verify-videos.mjs <id>`; use the exact
title/author it prints. Never guess: no verified video that fits → omit the section.

## 4. Style

* Second person, direct, concrete. Short paragraphs. No hype, no filler, no em-dash overuse.
* 1,200–2,200 words per lesson (file ≥ 900 words is enforced). Teach *why*, not just flags.
* Show commands that run in bash **and** PowerShell where possible (single-line, or note the
  difference: `${PWD}`, line continuation, `curl.exe`). Shell-specific steps go in a container shell.
* Correct over impressive: no invented flags, versions or output. Mark approximate numbers as such.
* Show trade-offs and when **not** to use something. Define a term the first time it appears.
* Beginner modules assume nothing from later modules; link forward instead of explaining twice.
* `::: details Solution` for collapsible answers. No emojis in headings except `▶ Walkthrough`, `🎬 Watch`.

## 5. Module pages

* `index.md`: `# Module NN · Title`, one-line promise, *What you'll learn*, *Why it matters*, *Lessons*
  (table with links and one-liners, lab last), *Prerequisites*, *The lab*.
* `lab.md`: goal, `<LabLink>`, numbered steps with commands **and expected output**, 4–5 exercises
  with `::: details Solution`, stretch goals, *What you practiced*, link to the next module.
* `SPEC.md`: Objectives; Lessons table (file | must cover | walkthrough); Lab; Acceptance.
