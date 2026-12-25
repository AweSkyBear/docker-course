# The development loop: watch & debug

> After this lesson you can save a file and see the effect in the container a moment later, stop at a
> breakpoint inside it, and reset your environment to a known state in one line.

## Why it matters

Containers make a project easy to *start*. If you are not careful, they make it slow to *work on*:
change a line, rebuild, recreate, wait, check. Half a minute, two hundred times a day. After a week,
people run the API directly on their laptop again, with their own Node version, and the environments
drift apart. You are back where you started.

The goal of this lesson is a loop that feels like local development, with the consistency of a
container: save, and it is there.

## Three ways to get code into a running container

| | Rebuild | Bind mount | Compose watch |
| --- | --- | --- | --- |
| How | `up -d --build` | `volumes: ./src:/app/src` | Rules under `develop.watch` |
| Delay | Seconds to minutes | None | About a second |
| `node_modules` | In the image | Easily hidden or mixed with the host's | In the image, untouched |
| File events on Windows/macOS | Not needed | May be lost | Reliable, because the file is written inside the container |
| Container can change your files | No | **Yes** | No, one direction only |
| New dependency | Included | Install by hand | Automatic rebuild |

Bind mounts are not wrong. On Linux they are fast and simple, and for files the container has to write
*back* to the project (generated code, snapshots), they are the only option of the three. But for source
code on a mixed team, watch avoids most of the problems from
[module 03](/modules/03-data/02-bind-mounts).

## Compose watch

You describe which files matter and what should happen when they change:

```yaml
services:
  api:
    build: ./api
    command: ['node', '--watch', 'src/server.mjs']
    develop:
      watch:
        - action: sync
          path: ./api/src
          target: /app/src
        - action: rebuild
          path: ./api/package-lock.json

  web:
    build: ./web
    develop:
      watch:
        - action: sync
          path: ./web/public
          target: /usr/share/nginx/html
        - action: sync+restart
          path: ./web/default.conf
          target: /etc/nginx/conf.d/default.conf
```

```bash
docker compose watch
```

The command starts the services if necessary, stays in the foreground and reports each action.
`docker compose up --watch` does the same and shows the logs as well.

| `action` | What happens | Suitable for |
| --- | --- | --- |
| `sync` | The changed file is copied into the running container | Source code, if something in the container reloads it. Static files |
| `sync+restart` | Copy, then restart the container | Configuration read only at startup, such as `nginx.conf` |
| `rebuild` | Build the image and replace the container | Dependencies, the Dockerfile, compiled languages |

A `sync` alone only copies. Somebody in the container has to notice the new file. With static files,
nginx reads them on every request. With a Node server, that is the job of `node --watch`, which restarts
the process when an imported file changes. Other ecosystems have equivalents: `nodemon`, `uvicorn
--reload`, Vite's hot module replacement, Spring Boot DevTools.

Why `rebuild` for `package-lock.json`? The packages are installed by `npm ci` in the image. A new
dependency therefore needs a new image, and thanks to the layer cache this happens only when the file
really changes.

::: tip 🌉 Bridge
It is like deploying to a tiny server that is one second away. `sync` is uploading a file, `sync+restart`
is uploading a configuration and restarting the service, `rebuild` is a full deployment. You decide once
which change needs which procedure, and Compose carries it out on every save.
:::

### Requirements

- The service must have a **`build:`** section. Finished images cannot be watched.
- The container's user must be allowed to **write to the target**. If your image runs as `node`, copy the
  source with `COPY --chown=node:node . .`. Otherwise the sync fails with a permission error.
- The image needs `stat`, `mkdir` and `rmdir`. Every normal base image has them, and minimal
  "distroless" images do not.
- Files matching `.dockerignore` are skipped, and each rule can have its own `ignore:` list.

Files that are synced live in the container's writable layer. If the container is recreated without a
build, it starts with the state of the image. So after a long session, run `up -d --build` once.

## Development settings belong in the override file

None of this should reach production. From [lesson 3](/modules/05-compose/03-config-and-profiles) you know
the place: `compose.override.yaml` contains the watch rules, `node --watch`, the debugger port and the
published database port. `compose.yaml` remains the plain description. On your machine you type
`docker compose watch`; the server uses `-f compose.yaml`.

## Attaching a debugger

`console.log` works in containers, but breakpoints do too. The debugger in your editor connects to Node
over a network port. For this, the port must be open, and you know the rules: listen on `0.0.0.0` in the
container, publish on `127.0.0.1` on the host.

```yaml
api:
  command: ['node', '--watch', '--inspect=0.0.0.0:9229', 'src/server.mjs']
  ports:
    - '127.0.0.1:9229:9229'
```

In VS Code, add this to `.vscode/launch.json` and start it with F5:

```json
{
  "version": "0.2.0",
  "configurations": [
    {
      "name": "Attach to api container",
      "type": "node",
      "request": "attach",
      "port": 9229,
      "restart": true,
      "localRoot": "${workspaceFolder}/api",
      "remoteRoot": "/app"
    }
  ]
}
```

`localRoot` and `remoteRoot` say that `api/` on your machine is `/app` in the container. If these two do
not match, breakpoints stay grey. `restart: true` reconnects after `node --watch` has restarted the
process. To debug code that runs right at startup, use `--inspect-brk`, which pauses before the first
line. Without VS Code, open `chrome://inspect` in Chrome.

::: warning The debugger is remote control
Whoever reaches port 9229 can run any code in your container. Publish it on `127.0.0.1` only, and never
in production.
:::

The approach is the same for other languages: `debugpy` on 5678 for Python, JDWP on 5005 for Java, Delve
for Go.

## One-off commands

You will regularly need to do something *in* the environment: run a script, look at the database, add a
package. Do it in a container, not on the host, and you use the right versions automatically:

```bash
docker compose exec db psql -U app -d shop
docker compose run --rm api node src/report.mjs
docker compose run --rm --no-deps api node --version
```

`exec` uses the running container, and `run --rm` a fresh one. `run` also starts the dependencies;
`--no-deps` prevents that.

**Adding a package** requires a little thought: the lock file has to change in your project, not just in
the container. If you have Node on your machine, `npm install left-pad --package-lock-only` updates only
the two JSON files and installs nothing. Without Node, borrow it:

```bash
docker run --rm -v "${PWD}/api:/app" -w /app node:24-alpine npm install left-pad --package-lock-only
```

Watch notices the changed lock file and rebuilds the image.

## Sample data

An empty application is hard to work on. Write a **seed** script that inserts sample data, and make it a
service with a profile:

```yaml
seed:
  build: ./api
  command: ['node', 'src/seed.mjs']
  profiles: [seed]
  depends_on:
    migrate:
      condition: service_completed_successfully
```

```bash
docker compose run --rm seed
```

Make it repeatable, for example by checking whether data already exists. Keep it separate from the
migrations as well: those also run in production, and "Test User 1" should not.

## Resetting the environment

Sooner or later your local state is a mess. Choose the smallest step that helps:

| Problem | Command |
| --- | --- |
| A service behaves strangely | `docker compose restart api` |
| The container's state is odd | `docker compose up -d --force-recreate api` |
| The image is out of date | `docker compose up -d --build api` |
| I do not trust the build cache | `docker compose build --no-cache api` |
| The **data** is a mess | `docker compose down -v`, then `up -d --wait` and `run --rm seed` |

The last line is worth writing in the README. If a complete reset takes one minute and gives you sample
data, nobody is afraid to try out a risky migration. That confidence is one of the best arguments for
developing with containers.

## Do I have to run everything in containers?

No. A common and sensible compromise is to run the databases and other infrastructure in Compose, and the
service you are currently working on directly on your machine:

```bash
docker compose up -d db redis
npm run dev
```

You then need a published database port on `127.0.0.1`, and `localhost` in the connection string. You gain
the most direct editor integration, and lose the guarantee that everyone uses the same runtime. For a
large frontend with hot reloading this is often the better choice. For the backend, watch usually is.

## ▶ Walkthrough

<SequencePlayer
  title="Two saves: a source file and a dependency"
  :actors="[
    { id: 'you', label: 'editor', icon: '🧑‍💻' },
    { id: 'watch', label: 'compose watch', icon: '👀' },
    { id: 'docker', label: 'Docker', icon: '🐳' },
    { id: 'api', label: 'api', icon: '⚙️' },
  ]"
  :steps="[
    { from: 'you', to: 'watch', label: 'save api/src/server.mjs', say: 'You save a source file. Compose watch runs on your machine, so it receives the file event directly from your operating system.' },
    { from: 'watch', to: 'watch', label: 'rule: sync /app/src', kind: 'self', say: 'The path matches the sync rule for the source folder.' },
    { from: 'watch', to: 'api', label: 'copy file into container', say: 'The changed file is copied into the running container. No image is built.' },
    { from: 'api', to: 'api', label: 'node --watch restarts', kind: 'self', say: 'Inside the container, node watch sees a changed file on its own filesystem and restarts the process.' },
    { from: 'api', to: 'you', label: 'new behaviour', kind: 'res', say: 'About a second after saving, the next request is answered by the new code.' },
    { from: 'you', to: 'watch', label: 'save package-lock.json', say: 'Now you add a dependency, which changes the lock file.' },
    { from: 'watch', to: 'docker', label: 'rule: rebuild', say: 'This file has a rebuild rule, because packages are installed while the image is built.' },
    { from: 'docker', to: 'docker', label: 'npm ci, new layers', kind: 'self', say: 'The build reuses the cached layers before the lock file and runs npm ci again.' },
    { from: 'docker', to: 'api', label: 'recreate container', kind: 'event', say: 'Compose replaces the container with one from the new image. The package is available, and the source in the image is current as well.' },
  ]"
/>

## Common pitfalls

::: warning sync without a reload
The file is in the container, but the old code keeps running, because the process loaded it at startup.
Combine `sync` with `node --watch` or an equivalent, or use `sync+restart`.
:::

::: warning A bind mount and a watch rule for the same path
Both change the same files and get in each other's way. Choose one of them per path.
:::

::: warning Saving into the void
With `docker compose up -d` alone, nobody is watching. The rules in the file only take effect while
`docker compose watch` (or `up --watch`) is running.
:::

::: warning npm install inside the running container
It works until the container is replaced, and your lock file knows nothing about it. Change the lock file
in the project and let the image be rebuilt.
:::

## Quiz

<Quiz :questions="[
  { q: 'Which action suits a changed <code>package-lock.json</code>?', options: ['sync', 'sync+restart', 'rebuild', 'No action is needed'], answer: 2, explain: 'Packages are installed while the image is built, so a new image is needed. Copying the lock file alone installs nothing.' },
  { q: 'You use <code>sync</code> for a Node server that was started with <code>node server.mjs</code>. You save, and nothing changes. Why?', options: ['The process does not reload the file', 'sync only works with bind mounts', 'The image has to be pushed first', 'The port is not published'], answer: 0, explain: 'The file has arrived, but Node read the old one at startup. Use <code>node --watch</code> or the action sync+restart.' },
  { q: 'Which settings let your editor reach a debugger in a container, safely?', options: ['Listen on 127.0.0.1, publish on 0.0.0.0', 'Listen on 0.0.0.0, publish on 0.0.0.0', 'Listen on 127.0.0.1, publish on 127.0.0.1', 'Listen on 0.0.0.0, publish on 127.0.0.1'], answer: 3, explain: 'Inside, the process must accept connections on eth0. Outside, only your own machine should reach the port, because a debugger can run arbitrary code.' },
  { q: 'Why is a seed script not a migration?', options: ['Seeds are always written in SQL', 'Migrations also run in production', 'Migrations cannot insert any data', 'Seeds must run before migrations'], answer: 1, explain: 'Sample data should never reach production, so keep it in a script of its own that you start deliberately.' },
  { q: 'Your local database is full of broken test data. What is the direct way back?', options: ['docker compose restart db', 'docker compose up -d --build', 'docker compose down -v, then up and seed', 'docker compose pull db'], answer: 2, explain: 'Only <code>down -v</code> removes the volume with the data. Migrations and the seed then build a known state again.' },
]" />

## Key takeaways

- **Compose watch** copies changes into the container and avoids the usual bind mount problems.
- **`sync`** for code that reloads itself, **`sync+restart`** for configuration, **`rebuild`** for
  dependencies.
- The container's user must be able to **write** to the target: `COPY --chown`.
- Development settings go in **`compose.override.yaml`**.
- Debugger: **`0.0.0.0` inside, `127.0.0.1` outside**, never in production.
- A one-minute reset (**`down -v`, `up --wait`, seed**) makes it safe to experiment.
