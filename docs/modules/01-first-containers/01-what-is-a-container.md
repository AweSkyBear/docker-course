# What a container is (and is not)

> After this lesson you can explain what a container is in one sentence, how it differs from a virtual
> machine, and when a container is not the right tool.

## Why it matters

You finish a feature. It runs on your laptop. A colleague pulls the branch and gets an error about a missing
library. The test server has an older version of Python. In production, the program cannot find a font that you
happen to have installed. The code is the same everywhere. Four computers, four results.

"It works on my machine" is rarely about the code. It is about everything **around** the code: the language
version, system libraries, configuration, file locations and the exact command that starts the program. That
list usually lives in a README that was correct last year.

A container packages the program **together with** those surroundings. To use containers with confidence, you
first need to know what one is. Many people imagine a tiny computer inside the computer, and that picture
leads to wrong conclusions.

## A process with a fence around it

When you start a program, the operating system creates a **process**. Your editor is a process, and so is your
browser. Normally every process sees the same machine: the same files, the same list of other processes, the
same network.

A **container** is a process that has been given its own view of the machine:

- its own **files**: it sees the files from its image, not the ones on your disk;
- its own **process list**: it cannot see your browser or other containers;
- its own **network**: its own address and its own set of ports;
- a **budget**: optionally, a limit on how much memory and CPU it may use.

That is the whole trick: **a container is a normal process with a fence around it.** There is no boot sequence
and no second operating system. This also explains the most important rule of the module: when the process
ends, the container stops.

You can see the fence with one command. Alpine is a very small Linux distribution, and `ps` lists processes:

```bash
docker run --rm alpine:3.22 ps
```

```text
PID   USER     TIME  COMMAND
    1 root      0:00 ps
```

Your computer is running hundreds of processes. From inside the container there is exactly one: the `ps`
command itself, with process ID 1. Now look at the operating system files:

```bash
docker run --rm alpine:3.22 cat /etc/os-release
```

The output starts with `NAME="Alpine Linux"`, whatever is installed on your own machine. Those files came from
the image.

::: tip 🌉 Bridge
If you have used a Python virtual environment or a project's own `node_modules`, you know the idea of giving a
project its own dependencies. A container extends that from language packages to **everything** the program can
see: the runtime, system libraries, files and network.
:::

### How the fence is built

Linux provides the fence, not Docker. Two features of the kernel (the core of the operating system) do most of
the work. **Namespaces** decide what a process can *see*. **Control groups**, or cgroups, decide how much it can
*use*. Docker's job is to set them up with one command, and to supply the files.

That is enough for now. When you are curious, [Module 09](/modules/09-internals/) builds a container by hand
from these parts.

## Containers and virtual machines

A **virtual machine** (VM) imitates a whole computer. It has virtual hardware, boots its own operating system
with its own kernel, and runs your program on top of that. A container skips all of it and shares the kernel
that is already running.

```text
   Virtual machines                     Containers

┌────────┐  ┌────────┐             ┌────────┐  ┌────────┐
│ App A  │  │ App B  │             │ App A  │  │ App B  │
│ files  │  │ files  │             │ files  │  │ files  │
│ kernel │  │ kernel │             └────────┘  └────────┘
└────────┘  └────────┘             ┌────────────────────┐
┌────────────────────┐             │   shared kernel    │
│ hypervisor + host  │             └────────────────────┘
└────────────────────┘
```

| | Virtual machine | Container |
| --- | --- | --- |
| Contains | A full operating system with its own kernel | A program and the files it needs |
| Starting means | Booting an operating system | Starting a process |
| Typical start time | Tens of seconds | Around a second or less |
| Typical size | Gigabytes | Megabytes to hundreds of megabytes |
| Isolation | Very strong: separate kernels | Good, but the kernel is shared |
| Good for | Other operating systems, strict separation | Packaging and running applications |

A house and an apartment are a fair comparison. A house has its own foundation, plumbing and heating. An
apartment has its own front door and rooms but shares the building's infrastructure. Apartments are cheaper and
quicker to provide. But if something goes wrong with the foundation, it affects everybody.

They are not rivals. In the cloud, containers usually run **inside** virtual machines: the VM separates
customers, and the containers package the applications.

## What this means on Windows and macOS

Linux containers need a Linux kernel, and Windows and macOS do not have one. So Docker Desktop, OrbStack and
similar tools quietly run **one** small Linux virtual machine, and all your containers run inside it as normal
processes. You can ask a container which kernel it uses:

```bash
docker run --rm alpine:3.22 uname -r
```

On Windows with WSL 2, the answer looks like this:

```text
6.6.87.2-microsoft-standard-WSL2
```

Alpine did not bring that kernel along. It belongs to the shared virtual machine. On a Linux computer, you would
see the kernel version of the computer itself.

This has a few practical effects:

- Docker needs some memory even when no container is running, because the virtual machine does.
- Files shared between your disk and a container cross a boundary, which can be slow in large projects.
- What you learn here applies unchanged on a Linux server, where there is no extra layer.

Windows containers also exist, for software that requires Windows. They are a separate world, and this course does
not use them.

## What a container is not

**It is not a small server that you log in to and maintain.** It is closer to a program you start and stop. You do
not update software inside it. You replace it with a new container.

**It is not permanent storage.** A container can write files, but those files are removed with the container.
[Module 03](/modules/03-data/) shows where data should go.

**It is not a perfect security wall.** The fence is real, and it is useful. But the kernel is shared, so a kernel
bug or a careless option can open a gap. Do not run software you distrust and assume that the container
protects you. [Module 10](/modules/10-security/) goes into detail.

**It is not a guarantee that everything is identical.** The files inside are identical. The amount of memory, the
processor type, the network and the configuration can still differ between machines.

## When not to use a container

Containers have a cost: one more tool to learn, images to build and update, and an extra step between you and your
program. They may not pay off for:

- a small script that only you run;
- graphical desktop applications;
- a static site on a platform that builds and hosts it for you;
- software that needs a different operating system kernel.

They pay off when several people or machines must run the same thing, when a project needs services such as a
database, or when you deploy to servers.

## ▶ Walkthrough

The same application on two computers, first without and then with a container.

<SequencePlayer
  title="Works on my machine, and on yours"
  :actors="[
    { id: 'dev', label: 'You', icon: '🧑‍💻' },
    { id: 'laptop', label: 'Your laptop', icon: '💻' },
    { id: 'server', label: 'Server', icon: '🖥️' },
    { id: 'box', label: 'Container', icon: '📦' },
  ]"
  :steps="[
    { from: 'dev', to: 'laptop', label: 'run the app', say: 'You run your application. It uses Node 24 and a system library that you installed months ago and forgot about.' },
    { from: 'laptop', to: 'dev', label: 'works', kind: 'res', say: 'Everything it needs happens to be there, so it works.' },
    { from: 'dev', to: 'server', label: 'copy the code, run it', say: 'You copy only the code to the server and start it there.' },
    { from: 'server', to: 'dev', label: 'library not found', kind: 'error', say: 'The server has a different runtime and lacks the library. The code is the same, but the surroundings are not.' },
    { label: 'package code + surroundings', over: ['dev', 'laptop'], say: 'Now you put the code, the runtime and the library into one image.' },
    { from: 'dev', to: 'server', label: 'send the image, run it', say: 'The server receives the image and starts a container from it. Nothing else has to be installed.' },
    { from: 'server', to: 'box', label: 'start a process, add the fence', say: 'The server starts your program as a normal process, with its own files, process list and network.' },
    { from: 'box', to: 'dev', label: 'works', kind: 'res', say: 'The program finds exactly the files it had on your laptop, so it behaves the same way.' },
  ]"
/>

## 🎬 Watch

<VideoEmbed id="Gjnup-PuquQ" title="Docker in 100 Seconds" author="Fireship" />

## Common pitfalls

::: warning Thinking of a container as a lightweight virtual machine
The comparison helps for five minutes and then misleads. It makes you look for a boot process, install updates
inside, and wonder why the container stops. Think "process with a fence", and the behaviour makes sense.
:::

::: warning Starting several programs in one container
Because a container is built around one main process, putting a web server and a database together makes both harder
to restart, update and read logs from. Use one container per job. [Compose](/modules/05-compose/) makes running
several of them easy.
:::

::: warning Trusting the fence with unknown software
An image from a stranger is a program from a stranger. Prefer official and well-known images, and do not weaken the
isolation with options that you do not understand.
:::

## Quiz

<Quiz :questions="[
  { q: 'Which sentence describes a container best?', options: ['A small computer with its own kernel', 'A compressed folder with source code', 'A normal process with its own view of the machine', 'A backup of a server'], answer: 2, explain: 'A container is a process that sees its own files, processes and network. It uses the kernel that is already running.' },
  { q: 'Why does a container usually start much faster than a virtual machine?', options: ['It starts a process instead of booting an operating system', 'It is always written in a faster language', 'It keeps running in the background when stopped', 'It skips loading its files'], answer: 0, explain: 'A virtual machine boots its own kernel and operating system. A container only has to start a program on a kernel that is already running.' },
  { q: 'You run <code>ps</code> in a new Alpine container and see one process. Why?', options: ['Alpine hides other processes to save memory', 'The other processes were stopped', 'The <code>ps</code> command is limited to one line', 'The container has its own process list'], answer: 3, explain: 'The container only sees processes inside its own fence. The rest of the machine is still running, but it is not visible from there.' },
  { q: 'Which kernel does a Linux container use on a Windows laptop with Docker Desktop?', options: ['The kernel included in the image', 'The kernel of a small Linux virtual machine', 'The Windows kernel', 'No kernel at all'], answer: 1, explain: 'Images do not contain a running kernel. Docker Desktop uses WSL 2, which provides one Linux kernel that all the containers share.' },
]" />

## Key takeaways

- A container is a **normal process with a fence**: its own files, process list and network, and optional limits.
- It shares the host's kernel. A virtual machine brings its own. That is why containers are smaller and start faster,
  and why their isolation is weaker.
- On Windows and macOS, containers run inside one small Linux virtual machine.
- When the main process ends, the container stops.
- Do not treat a container as a server to maintain, as storage, or as a perfect security wall.
- Next: [where containers come from](/modules/01-first-containers/02-images-and-registries).
