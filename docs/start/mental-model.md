# The Docker mental model

> After this lesson you can describe Docker in four words (recipe, image, container, registry), say who
> does the work when you type a command, and place every other Docker term on one map.

## Why it matters

People who struggle with Docker usually know plenty of commands. What they lack is a picture of what the
commands act on. They edit a Dockerfile and wonder why the running container did not change. They fix a
config file inside a container, and the fix is gone the next day. They delete a container and expect the
download to start again.

None of this is mysterious once you know which **thing** you are touching. This lesson gives you the map.
You do not have to memorize it, and you do not need to run anything yet. Every item has its own module.

## Recipe, image, container, registry

Four nouns carry almost everything:

```text
Dockerfile ──build──▶ image ──run──▶ container
 (recipe)               │
                       push / pull
                        │
                        ▼
                     registry
```

- A **Dockerfile** is a recipe: a text file that says how to assemble an environment. Start from this
  base, copy these files, run this command.
- An **image** is the result of following the recipe: a read-only package that contains your program and
  the files it needs, such as the language runtime and system libraries.
- A **container** is one running (or stopped) copy of an image. You can start many containers from one
  image, just as you can start a program many times.
- A **registry** is a server that stores images so that other machines can download them. Docker Hub is
  the best-known one.

The arrows matter as much as the nouns. Each one is an explicit step. Editing the Dockerfile changes
nothing until you **build**. A new image changes nothing until you **run** a container from it. Nobody else
sees your image until you **push** it.

::: tip 🌉 Bridge
You already work with this chain. Source code is compiled into a program, the program runs as a process,
and packages are published to npm, PyPI or Maven Central. Dockerfile, image, container and registry are the
same four roles, except that the package includes the whole environment and not only your code.
:::

## Who does the work: client and daemon

When you type `docker run`, the `docker` command does very little. It is a **client**. It sends a request to
the **daemon**, a program called `dockerd` that runs in the background. The daemon builds images, downloads
them, and starts containers.

This explains several things that confuse beginners:

- **"Cannot connect to the Docker daemon"** means the client is fine and the daemon is not running.
- Containers keep running after you close the terminal, because they belong to the daemon.
- Images are not files in your project folder. The daemon stores them in its own area.
- The daemon can run on another machine. On Windows and macOS it runs inside a small Linux virtual
  machine, which is why files and network ports sometimes need a little extra help to cross over.

::: tip 🌉 Bridge
It is the same split as `psql` and a PostgreSQL server, or a browser and a website. One side is where you
type, the other side is where things happen.
:::

## The boxes on the map

Around the four nouns you will meet a few more. Here is each one in a sentence, with the place where it is
explained properly.

| Box | In one sentence | Module |
| --- | --- | --- |
| **Dockerfile** | The recipe for an image, kept in Git next to your code. | [02 Building Images](/modules/02-building-images/) |
| **Image** | A read-only package made of stacked layers. | [01](/modules/01-first-containers/), [02](/modules/02-building-images/) |
| **Container** | A process running from an image, isolated from the rest of the machine. | [01 Your First Containers](/modules/01-first-containers/) |
| **Volume** | Storage that lives outside the container and survives it. | [03 Data & Volumes](/modules/03-data/) |
| **Network** | A private network on which containers find each other by name. | [04 Networking](/modules/04-networking/) |
| **Compose** | One file that describes several containers, their volumes and networks. | [05 Docker Compose](/modules/05-compose/) |
| **Registry** | The server you push images to and pull them from. | [02](/modules/02-building-images/04-tags-and-pushing), [08 CI/CD](/modules/08-cicd/) |
| **Orchestrator** | A system, such as Kubernetes, that keeps containers running across many machines. | [12 Orchestration](/modules/12-orchestration/) |

A typical web application uses most of them. The web server and the API are two containers from two images.
The database is a third container, and its files are in a volume. All three share a network. One Compose file
describes the lot. The images are in a registry, so a server can run exactly what you tested. Only when a
single server is no longer enough does an orchestrator enter the picture.

## Replace, do not repair

A traditional server is looked after. You log in, install an update, edit a configuration file and restart a
service. After two years nobody knows exactly what is on it, and nobody dares to rebuild it.

Containers encourage the opposite habit. You do not change a running container. You change the recipe, build a
new image, and start a new container that replaces the old one. This approach is called **immutable
infrastructure**.

| You want to… | Repairing (avoid) | Replacing (do this) |
| --- | --- | --- |
| Fix a bug | Edit the file inside the container | Fix the code, rebuild, start a new container |
| Update the runtime | Install it in the container | Change the base image in the Dockerfile, rebuild |
| Change a setting | Edit the configuration in the container | Start a new container with a different variable |
| Undo a bad release | Try to remember what changed | Start the previous image again |

The last row is the best argument. If every release is an image you still have, going back takes seconds.

Replacing has one condition: nothing valuable may live only inside a container. Whatever a program writes into
its own container disappears when the container is removed. Database files and uploads therefore belong in a
volume. That is not a flaw to work around. It forces you to decide which data matters.

## What Docker does not solve

Docker is good at one thing: packaging a program with its environment and running it in isolation. It is worth
knowing where that stops.

- **It does not fix the application.** A slow query is just as slow in a container.
- **It does not make things secure by itself.** An image can contain outdated libraries, and all containers on a
  host share one kernel. [Module 10](/modules/10-security/) covers what you have to do.
- **It does not back up your data.** A volume survives the container, not a broken disk or a mistaken delete.
- **It does not remove every platform difference.** An image is built for a processor type. One built only for
  ARM does not run natively on an Intel server.
- **It does not manage a fleet.** Docker runs containers on one machine. Spreading them over several, and
  replacing those that fail along with their machine, is an orchestrator's job.
- **It is not always worth it.** A static website on a hosting platform, a small script or a phone app may be
  simpler without it.

## ▶ Walkthrough

Follow one change from your editor to a server. Notice which thing changes at each step.

<SequencePlayer
  title="From recipe to a running container elsewhere"
  :actors="[
    { id: 'you', label: 'You', icon: '🧑‍💻' },
    { id: 'daemon', label: 'Your Docker', icon: '🐳' },
    { id: 'reg', label: 'Registry', icon: '📦' },
    { id: 'server', label: 'Server', icon: '🖥️' },
  ]"
  :steps="[
    { from: 'you', to: 'you', label: 'edit code and Dockerfile', kind: 'self', say: 'You change your code or the recipe. Nothing else in the picture has changed yet.' },
    { from: 'you', to: 'daemon', label: 'docker build', say: 'You ask the daemon to follow the recipe. The result is a new image. The old image and any running container are untouched.' },
    { from: 'you', to: 'daemon', label: 'docker run', say: 'You start a container from the new image and test it on your own machine.' },
    { from: 'daemon', to: 'reg', label: 'docker push', say: 'The image works, so you push it. The registry now has a copy that other machines can download.' },
    { from: 'server', to: 'reg', label: 'docker pull', say: 'The server asks for the same image.' },
    { from: 'reg', to: 'server', label: 'same image, same contents', kind: 'res', say: 'It receives exactly what you tested, including the runtime and the system libraries. Nothing is installed on the server.' },
    { from: 'server', to: 'server', label: 'stop old, start new', kind: 'self', say: 'The server does not repair the old container. It stops it and starts a new one from the new image.' },
    { label: 'problem? run the previous image', over: ['reg', 'server'], say: 'If the new version misbehaves, the previous image still exists. Going back means starting it again.' },
  ]"
/>

## Common pitfalls

::: warning Expecting a running container to pick up a new image
Building an image does not touch containers that already run. They keep using the image they were started from.
Remove the container and start a new one.
:::

::: warning Confusing stop, remove and delete
Stopping a container ends its process but keeps its files. Removing it deletes those files. Neither one deletes the
image. Three different things, three different commands.
:::

::: warning Fixing things inside the container
It feels fast, and the fix disappears with the container. Going inside to **look** is fine. Going inside to **change**
something is a sign that the Dockerfile or the configuration needs the change.
:::

## Quiz

<Quiz :questions="[
  { q: 'You edit a Dockerfile. What else has changed at that moment?', options: ['The image', 'The running container', 'Nothing, until you build', 'The copy in the registry'], answer: 2, explain: 'Each step is explicit. The recipe only affects an image when you build, and only affects containers when you start new ones from that image.' },
  { q: 'What is the relationship between an image and a container?', options: ['A container is a running or stopped copy of an image', 'An image is a paused container', 'They are two words for the same thing', 'A container stores images for other machines'], answer: 0, explain: 'The image is the read-only package. Any number of containers can be started from it. Storing images for other machines is the job of a registry.' },
  { q: 'You close the terminal in which you started a background container. What happens to the container?', options: ['It is deleted', 'It is paused until you return', 'It moves to the registry', 'It keeps running, because the daemon runs it'], answer: 3, explain: 'The docker command is only a client. The daemon owns the containers, so they do not depend on your terminal.' },
  { q: 'A setting in a running container is wrong. What fits the replace, do not repair habit?', options: ['Edit the file inside the container', 'Start a new container with the right setting', 'Reinstall Docker', 'Back up the container and wait'], answer: 1, explain: 'Changes made inside a container are lost when it is replaced. Put the setting in the way you start the container, or in the image.' },
  { q: 'Which problem does Docker solve on its own?', options: ['Slow database queries', 'Backups of your data', 'Shipping a program with its environment', 'Moving work away from a failed machine'], answer: 2, explain: 'Packaging and isolated running is what Docker does. Performance, backups and managing many machines need other tools and work.' },
]" />

## Key takeaways

- **Dockerfile** (recipe) → build → **image** (package) → run → **container** (process). A **registry** shares images.
- Every arrow is a separate, explicit step. If "nothing changed", you probably skipped one.
- The `docker` command is a client. The **daemon** does the work and owns images and containers.
- **Replace, do not repair**: change the recipe and start a new container.
- Data that matters lives outside the container, in a volume.
- Docker packages and isolates. It does not tune, secure, back up or orchestrate by itself.
- Next: [run your first containers](/modules/01-first-containers/).
