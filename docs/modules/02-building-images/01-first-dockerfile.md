# Your first Dockerfile

> After this lesson you can write a Dockerfile for a small app, build it, run it, and control which of
> your files end up in the image.

## Why it matters

Your project works, and a colleague wants to run it. You send the repository and a list: install Node 24, not 22. Run this
command first. Set that variable. On a Mac, do this differently. Half an hour later the questions arrive.

A Dockerfile replaces that list with a text file that a computer can follow. It is short, it sits next to your code in Git,
and it is never out of date for long, because a wrong step makes the build fail.

## An app to package

Create an empty folder with one file, `server.mjs`. It is a complete web server without any dependencies:

```js
import { createServer } from 'node:http'

const server = createServer((req, res) => {
  res.end('Hello from my own image!\n')
})

server.listen(3000, () => console.log('Listening on port 3000'))

// docker stop sends SIGTERM: finish properly instead of being killed after 10 seconds
process.on('SIGTERM', () => server.close(() => process.exit(0)))
```

You do not need Node on your computer. That is rather the point.

## The Dockerfile

Next to it, create a file named exactly `Dockerfile`, with a capital D and no extension:

```dockerfile
FROM node:24-alpine
WORKDIR /app
COPY server.mjs .
EXPOSE 3000
CMD ["node", "server.mjs"]
```

Read it as a recipe. *Start with a small Linux that has Node 24. Work in the folder `/app`. Put my file there. The app uses port
3000. To start it, run `node server.mjs`.*

Here are the instructions one by one, together with `RUN`, which you will need soon:

| Instruction | What it does | When |
| --- | --- | --- |
| `FROM image` | Chooses the base image to build on. Every Dockerfile needs it. | Build |
| `WORKDIR /path` | Sets the current folder for everything that follows. Creates it if needed. | Build and run |
| `COPY source target` | Copies files from your project into the image. | Build |
| `RUN command` | Executes a command, and keeps the files it changes. | Build |
| `EXPOSE port` | Documents which port the app uses. | Documentation |
| `CMD ["program", "arg"]` | Sets the default command of the container. | Run |

Three of these deserve a closer look.

**`RUN` and `CMD` happen at different times.** `RUN` executes while the image is being **built**, for example to install
dependencies. `CMD` executes nothing during the build. It is a note in the image that says what to start when a **container** runs.

**`EXPOSE` does not open anything.** It is documentation for people and tools. To reach the app you still need `-p` with
`docker run`.

**`WORKDIR` is better than `RUN cd`.** Each `RUN` starts in the current `WORKDIR`, so a `cd` in one `RUN` has no effect on the next
instruction.

::: tip 🌉 Bridge
If you have written a CI pipeline, this looks familiar: choose a base, copy the code, run some steps. The difference is that the
result is not a green check mark but a package that you can start.
:::

## Build it

In the folder with the two files, run:

```bash
docker build -t hello-web .
```

`-t hello-web` gives the image a name (`-t` stands for *tag*). The **dot at the end** matters. It says which folder to build from,
and beginners often leave it out.

```text
[+] Building 1.3s (8/8) FINISHED
 => [internal] load build definition from Dockerfile
 => [internal] load metadata for docker.io/library/node:24-alpine
 => [internal] load .dockerignore
 => [internal] load build context
 => [1/3] FROM docker.io/library/node:24-alpine@sha256:...
 => [2/3] WORKDIR /app
 => [3/3] COPY server.mjs .
 => exporting to image
 => => naming to docker.io/library/hello-web:latest
```

(Shortened. Times and the number of internal steps vary.) There are three numbered steps, although the file has five
instructions. `EXPOSE` and `CMD` only store settings, so there is nothing to execute.

## Run it

```bash
docker run -d --name hello -p 8080:3000 hello-web
curl http://localhost:8080
```

```text
Hello from my own image!
```

In Windows PowerShell, use `curl.exe`, or open the address in a browser. The host port is 8080, because you chose it. The
container port is 3000, because the program listens there.

Now change the text in `server.mjs` and request the page again. **Nothing changes.** The image contains a *copy* of the file from the
moment you built it. To see your change, build again and replace the container:

```bash
docker build -t hello-web .
docker rm -f hello
docker run -d --name hello -p 8080:3000 hello-web
```

This loop of build, remove and run is the basic rhythm. It feels clumsy for constant small edits, and later you will learn faster ways
to develop, with [bind mounts](/modules/03-data/02-bind-mounts) and [Compose Watch](/modules/05-compose/04-dev-loop).

## The build context

What does the dot mean? It names the **build context**: the folder whose files the build may use.

The build does not run in your terminal. It runs in the Docker engine, which may be in a virtual machine or on another computer. The
engine cannot simply open files on your disk. The client sends it the files it needs from the context. This has two consequences:

- `COPY` can only reach files **inside** the context. `COPY ../shared .` does not work, because the parent folder was not included.
- Anything in the context can end up in the image, **including files you forgot about**.

The Dockerfile itself can be somewhere else. `-f` selects it, and the context remains the last argument:

```bash
docker build -t hello-web -f docker/web.Dockerfile .
```

## Copy more than one file

Real projects consist of many files, so you will often see this:

```dockerfile
COPY . .
```

The first dot is the context, and the second one is the current `WORKDIR` in the image. It copies **everything**, and that is
convenient and dangerous. Your project folder probably contains things like these:

- `node_modules/` or a virtual environment, large and built for *your* operating system;
- `.git/`, the complete history of the project;
- `.env`, with passwords;
- build output, logs and editor settings.

## .dockerignore

A file named `.dockerignore` in the context folder lists what should be left out. It works much like `.gitignore`:

```text
.git
.env
.env.*
node_modules
dist
*.log
Dockerfile
.dockerignore
```

Ignored files are not sent to the engine at all. That makes builds faster, images smaller, and accidents less likely. Create this file
**together with** the first Dockerfile, not after the first accident.

One difference from `.gitignore` often causes surprises. A pattern without a slash only matches at the **top** of the context. To
ignore `node_modules` in all subfolders, write `**/node_modules`.

To check the result, look into the image:

```bash
docker run --rm hello-web ls -la /app
```

::: warning A file in an image is public to everyone who has the image
Anyone who can pull the image can read every file in it. There is no hidden corner. Keep passwords, keys and `.env` files out of the
image, without exception.
:::

## When dependencies come in

Most projects need an installation step. For a Node project with a `package.json` and a lock file, the Dockerfile grows like this:

```dockerfile
FROM node:24-alpine
WORKDIR /app
COPY . .
RUN npm ci
EXPOSE 3000
CMD ["node", "server.mjs"]
```

The equivalent for Python has the same shape, with a different base image and different commands:

```dockerfile
FROM python:3.13-slim
WORKDIR /app
COPY . .
RUN pip install --no-cache-dir -r requirements.txt
EXPOSE 8000
CMD ["python", "app.py"]
```

Both work. Both also have a weakness: they install all the dependencies again after **every** change to your code. Why, and how to fix
it by moving a single line, is the subject of the next lesson.

## ▶ Walkthrough

What happens between `docker build` and the finished image?

<SequencePlayer
  title="docker build, step by step"
  :actors="[
    { id: 'cli', label: 'docker CLI', icon: '⌨️' },
    { id: 'builder', label: 'Builder', icon: '🏗️' },
    { id: 'hub', label: 'Docker Hub', icon: '☁️' },
    { id: 'store', label: 'Image store', icon: '🗄️' },
  ]"
  :steps="[
    { from: 'cli', to: 'builder', label: 'build -t hello-web .', say: 'You start a build. The client contacts the builder, which is part of the Docker engine.' },
    { from: 'cli', to: 'builder', label: 'Dockerfile and .dockerignore', say: 'First the builder reads the recipe, and the list of files that should stay out.' },
    { from: 'builder', to: 'hub', label: 'node:24-alpine?', say: 'FROM names the base image. The builder asks the registry which version the tag points to.' },
    { from: 'hub', to: 'builder', label: 'base layers, if missing', kind: 'res', say: 'If the layers of the base image are not on your machine yet, they are downloaded.' },
    { from: 'cli', to: 'builder', label: 'context: server.mjs', say: 'The client sends the files from the context that the build needs. Ignored files stay on your disk.' },
    { from: 'builder', to: 'builder', label: 'WORKDIR, then COPY', kind: 'self', say: 'The builder works through the instructions. Each one that changes files adds a layer.' },
    { from: 'builder', to: 'builder', label: 'store EXPOSE and CMD', kind: 'self', say: 'EXPOSE and CMD do not run anything. They are saved as settings in the image.' },
    { from: 'builder', to: 'store', label: 'save as hello-web:latest', say: 'The finished image gets its name. You did not give a tag, so it is latest.' },
    { label: 'no container has been started', over: ['cli', 'store'], say: 'The build only produces a package. Your app starts when you use docker run.' },
  ]"
/>

## 🎬 Watch

<VideoEmbed id="gAkwW2tuIqE" title="Learn Docker in 7 Easy Steps - Full Beginner's Tutorial" author="Fireship" />

## Common pitfalls

::: warning Forgetting to rebuild, or to replace the container
If a change does not show up, ask two questions. Did I build a new image? Did I start a **new container** from it? `docker restart` keeps
the old image.
:::

::: warning An app that listens on localhost only
Many development servers bind to `127.0.0.1` by default. In a container, this means "reachable only from inside this container", and `-p`
cannot help. Configure the app to listen on `0.0.0.0`. [Module 04](/modules/04-networking/01-ports-and-localhost) explains why.
:::

::: warning Copying node_modules from your computer
Packages with compiled parts are built for your operating system and may crash in the image. Put the folder in `.dockerignore`, and
install in the image with `RUN`.
:::

::: warning Naming the file Dockerfile.txt
Some editors on Windows add an extension and hide it. The build then reports `failed to read dockerfile: open Dockerfile: no such file or directory`.
:::

## Quiz

<Quiz :questions="[
  { q: 'What is the difference between <code>RUN</code> and <code>CMD</code>?', options: ['There is none', '<code>RUN</code> executes during the build, <code>CMD</code> when a container starts', '<code>CMD</code> executes during the build, <code>RUN</code> when a container starts', '<code>RUN</code> is for Linux and <code>CMD</code> for Windows'], answer: 1, explain: 'RUN changes the image while it is being built. CMD only records the default command for containers.' },
  { q: 'What does the dot in <code>docker build -t web .</code> stand for?', options: ['The name of the Dockerfile', 'The folder in the image', 'The newest version', 'The build context, the folder whose files can be used'], answer: 3, explain: 'The last argument is the context. COPY can only use files from that folder.' },
  { q: 'Your Dockerfile contains <code>EXPOSE 3000</code>, but the browser cannot connect. What is missing?', options: ['A published port, such as <code>-p 8080:3000</code>', 'A second <code>EXPOSE</code> line', 'A different base image', 'The <code>--rm</code> flag'], answer: 0, explain: 'EXPOSE is documentation. Only publishing with -p connects a port on your computer to the container.' },
  { q: 'Why should <code>.env</code> be listed in <code>.dockerignore</code>?', options: ['Docker cannot read files that start with a dot', 'It makes the app start faster', 'Otherwise <code>COPY . .</code> puts its secrets into the image', 'The build would fail'], answer: 2, explain: 'Everything in the image can be read by anyone who has the image. Ignored files are not even sent to the builder.' },
  { q: 'You edited <code>server.mjs</code> and ran <code>docker restart hello</code>. The old text is still shown. Why?', options: ['The browser is always right', 'The image contains a copy made at build time', 'Restart takes ten minutes', 'The port is wrong'], answer: 1, explain: 'COPY stored the old file in the image. Build again, remove the container and run a new one.' },
]" />

## Key takeaways

- `FROM`, `WORKDIR`, `COPY`, `RUN`, `EXPOSE` and `CMD` cover most Dockerfiles.
- `RUN` happens at build time, `CMD` at run time, and `EXPOSE` is only documentation.
- `docker build -t name .` builds from the **context**, the folder at the end of the command.
- Write a `.dockerignore` from the start: `.git`, `.env`, dependencies and build output do not belong in the context.
- An image is a snapshot. After a change: build, remove the old container, run a new one.
- Next: [make your builds fast](/modules/02-building-images/02-layers-and-cache).
