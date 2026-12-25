# Welcome & how to learn

> You already know how to write software. This course teaches you to package it, run it anywhere, and
> understand what is happening when it does not run.

## Who this is for

You are a developer who has never used Docker, or who has copied `docker` commands from a README and
hoped for the best. You know one programming language, you can move around a terminal (`cd`, `ls`,
running a command), and you have a rough idea of what a web server, a port and a database are.

That is all you need. You do not need Linux administration skills, cloud experience or a powerful
computer. The sample apps are small JavaScript servers of about 30 lines, but nothing depends on you
being a JavaScript developer: the commands are the same for Python, Go, Java or PHP.

If you already use Docker every day, start with the [course map](#the-course-map) and jump to the
level that fits.

## What you will be able to do

The course has three levels. Each one is useful on its own, so you can stop after any of them.

**🌱 Beginner (modules 01–04).** You will be able to:

- explain what a container is, and how it differs from a virtual machine;
- run databases, web servers and command-line tools without installing them;
- write a Dockerfile, build an image and push it to a registry;
- keep data when a container is deleted, and let containers talk to each other.

**⚙️ Intermediate (modules 05–08).** You will be able to:

- describe a whole environment in one `compose.yaml` and start it with one command;
- build small, non-root images that start cleanly and stop gracefully;
- speed up builds with cache mounts, and build for Intel and ARM machines;
- test, build and release images from GitHub Actions.

**🚀 Advanced (modules 09–13).** You will be able to:

- explain what Docker asks the Linux kernel to do, and build a container by hand;
- restrict what a container may do, handle secrets, and verify where an image came from;
- limit, monitor and debug containers with a method instead of guesswork;
- judge whether you need Kubernetes, and roll out an app on it if you do.

Everything comes together in the capstone, **Dockyard**, a five-service app that you containerize,
harden and ship.

## How every lesson works

Each lesson has the same rhythm:

| Part | What it is |
| --- | --- |
| **Why it matters** | A concrete situation where not knowing this costs you time. |
| **Concepts** | Short sections with commands you can run and the output to expect. 🌉 *Bridge* callouts connect a new idea to something you already know. |
| **▶ Walkthrough** | An animated, narrated diagram. Step through it at your own pace, or press play and turn on 🔊 narration. |
| **🎬 Watch** | An optional video from a well-known channel, in some lessons. |
| **Common pitfalls** | Mistakes almost everybody makes once. |
| **Quiz** | Four or five questions with explanations. |
| **Key takeaways** | The lesson on a sticky note. |

At the bottom of a lesson you can **mark it complete**. Progress is stored only in your browser
(`localStorage`): there is no account and no tracking. Your dashboard is at [Your progress](/progress).

Each module ends with a **hands-on lab** in the `labs/` folder of the repository, with exercises and
hidden solutions. Docker is the only thing the labs need.

### Try the walkthrough player

Press **Next** (or play) to step through it.

<SequencePlayer
  title="How a walkthrough works"
  :actors="[
    { id: 'you', label: 'You', icon: '🧑‍💻' },
    { id: 'course', label: 'This course', icon: '📚' },
  ]"
  :steps="[
    { from: 'you', to: 'course', label: 'press Next', say: 'This is a walkthrough. Each step draws one arrow and shows a caption like this one.' },
    { from: 'course', to: 'you', label: 'one idea per step', kind: 'res', say: 'Answers are drawn as dashed arrows, requests as solid ones.' },
    { label: 'Notes span several actors', over: ['you', 'course'], say: 'A note like this one describes something that involves more than one actor.' },
    { from: 'you', to: 'course', label: 'something fails', kind: 'error', say: 'Errors have their own colour. You will see a few, because failures teach you the most about Docker.' },
    { from: 'you', to: 'you', label: 'turn on narration', kind: 'self', say: 'Turn on narration and your browser reads the captions aloud.' },
    { from: 'course', to: 'you', label: 'replay any time', kind: 'event', say: 'You can go back, change the speed, or open the transcript and read everything at once.' },
  ]"
/>

### Try a quiz

<Quiz :questions="[
  { q: 'Where is your course progress stored?', options: ['On a course server, linked to your email', 'In a cookie that is sent to GitHub', 'In your own browser, in localStorage'], answer: 2, explain: 'Progress never leaves your browser. Clearing the site data resets it.' },
  { q: 'What do you need installed to do the labs?', options: ['Docker. Node is optional', 'Node, Python and Docker', 'A Kubernetes cluster'], answer: 0, explain: 'Every lab runs in containers. Node 24 on your own machine is only needed if you want to run the automated check scripts.' },
]" />

## The course map

<CourseProgress compact />

The order is deliberate: **run → build → persist → connect → compose → production images → build
engine → pipeline → internals → security → operations → orchestration → capstone.** Each module
overview lists its prerequisites, so you can jump ahead when a project needs it.

## Suggested schedule

Reading, walkthroughs and labs add up to a little over 30 hours. Building the capstone takes several
more, so plan for **35–45 hours** in total. The beginner level alone is about nine hours.

| Pace | Plan |
| --- | --- |
| **Steady** (recommended) | 4 hours a week for about 10 weeks. One or two lessons per sitting, the lab on another day. |
| **Intensive** | Two full-time weeks: roughly one module a day, then the capstone. |
| **Weekend start** | Start Here and modules 01–02. You can run and build containers by Sunday evening. |
| **Working developer's path** | 01 → 02 → 03 → 04 → 05 → 06. This covers most day-to-day work. Add 08 when you set up CI. |

::: tip A study rhythm that works
Type the commands yourself instead of copying them, and guess the output before you press Enter. When
the result surprises you, stop and find out why. Take the quiz before re-reading, and do the lab on
another day, when you have to recall the material.
:::

## Before you start

1. [Set up your environment](/start/setup): install Docker, or open a GitHub Codespace.
2. Read [The Docker mental model](/start/mental-model): the map for everything that follows.
3. Start [Module 01: Your First Containers](/modules/01-first-containers/).

## Getting help

- **A command fails?** Read the last line of the error first, then look it up in
  [Troubleshooting by symptom](/reference/troubleshooting).
- **Stuck on a lab?** Every lab README has a troubleshooting section, and every exercise has a
  solution. Reading a solution after a real attempt is learning, not cheating.
- **A word you do not recognize?** Check the [Glossary](/reference/glossary).
- **Something in the course is wrong or unclear?** Open an issue in the course repository with the page
  URL, the exact command, the full output and your operating system. Remove passwords and tokens first.

Ready? Let's [set up your machine](/start/setup).
