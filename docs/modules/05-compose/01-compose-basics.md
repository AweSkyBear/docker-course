# From docker run to compose.yaml

> After this lesson you can turn a pile of `docker run` commands into one file, start and stop the
> whole thing with one command, and predict what Compose will do when you change a line.

## Why it matters

Your project's README says:

```bash
docker network create shop
docker run -d --name db --network shop -e POSTGRES_PASSWORD=demo-only -v pgdata:/var/lib/postgresql/data postgres:17-alpine
docker build -t shop-api ./api
docker run -d --name api --network shop -p 3000:3000 -e PGHOST=db -e PGPASSWORD=demo-only shop-api
```

A new colleague skips the first line and gets a confusing error. Another one already has a container
named `db` from a different project. Someone adds a cache, updates their own machine and forgets the
README. These commands describe *steps*. What you want to share is the *result*: these containers, on
this network, with this data.

## The same thing as a file

Compose reads a file named `compose.yaml`. Here is the README above, translated:

```yaml
name: shop

services:
  db:
    image: postgres:17-alpine
    environment:
      POSTGRES_PASSWORD: demo-only
    volumes:
      - pgdata:/var/lib/postgresql/data

  api:
    build: ./api
    ports:
      - '3000:3000'
    environment:
      PGHOST: db
      PGPASSWORD: demo-only
    depends_on:
      - db

volumes:
  pgdata:
```

```bash
docker compose up -d
```

There is nothing new in the containers themselves. Every flag has its place in the file:

| `docker run` | `compose.yaml` |
| --- | --- |
| `--name db` | The key under `services:` |
| image name at the end | `image:` |
| `docker build` + tag | `build:` |
| `-p 3000:3000` | `ports:` |
| `-e KEY=value` | `environment:` |
| `-v pgdata:/path` | `volumes:` in the service, and declared at the bottom |
| `--network shop` | Not needed: Compose creates one network per project |
| command after the image | `command:` |
| `--restart unless-stopped` | `restart: unless-stopped` |

Quote the port mappings. YAML has some surprising number formats, and quotes rule them out. You may see
`version: '3.8'` at the top of older files. It is obsolete, and Compose ignores it with a warning.
Delete it.

::: tip 🌉 Bridge
`package.json` replaced "first install these eleven libraries" with a file that states what the project
needs, and `npm install` makes it so. `compose.yaml` does the same for running services, and
`docker compose up` makes it so. In both cases you describe the desired state and let the tool work out
the steps.
:::

## Services, containers and the project

A **service** is the description: which image, which settings. A **container** is a running copy of it.
Usually there is one per service, but `docker compose up -d --scale worker=3` starts three.

A **project** is everything created from one file. Its name comes from `name:`, or from the folder name
if you leave that out. Compose puts it in front of whatever it creates:

```text
[+] Running 4/4
 ✔ Network shop_default   Created
 ✔ Volume "shop_pgdata"   Created
 ✔ Container shop-db-1    Started
 ✔ Container shop-api-1   Started
```

So two projects can both have a service called `db` without a conflict. For this reason, do not set
`container_name:`. It switches the prefix off, and with it the ability to run two copies.
`docker compose -p shop-test up -d` starts a second, independent instance of the same file with its own
network and its own empty volumes (the published ports still have to differ).

### Names are addresses

All services join the network `shop_default` and find each other **by service name**: the API connects to
`db:5432`. That is the DNS of [module 04](/modules/04-networking/02-networks-and-dns), set up for you. The rule
about ports is also the same: between services use the port the server listens on, and you need `ports:`
only for access from your machine. In the file above, the database publishes nothing and works
perfectly.

Need the separation of front and back? Declare networks:

```yaml
services:
  proxy: { image: nginx:alpine, networks: [front] }
  api: { build: ./api, networks: [front, back] }
  db: { image: postgres:17-alpine, networks: [back] }

networks:
  front:
  back:
```

## The commands you will use daily

Run these in the folder with the file, or in any folder below it:

| Command | What it does |
| --- | --- |
| `docker compose up -d` | Create and start everything, in the background |
| `docker compose up -d --build` | The same, and rebuild images first |
| `docker compose ps` | Status of the services (add `-a` for stopped ones) |
| `docker compose logs -f api` | Follow one service's log; without a name, all of them |
| `docker compose exec api sh` | A command in the **running** container |
| `docker compose run --rm api node script.mjs` | A command in a **new** container of that service |
| `docker compose stop` / `start` | Pause and continue; containers are kept |
| `docker compose down` | Remove containers and networks. **Volumes stay** |
| `docker compose down -v` | Remove the volumes as well. **Data is gone** |

Pay attention to two pairs. `exec` enters a container that is already running, and `run` starts an
additional one with the same configuration. `run` is right for one-off tasks, and it does not publish
the service's ports, so it does not collide with the running copy.

And `down` is safe while `down -v` is not. Containers and networks are recreated in a second. A volume
is not. Get used to typing `down` and adding `-v` only when you mean "delete my database".

Without `-d`, `up` stays in the foreground and shows all logs, coloured by service. Ctrl+C stops the
containers.

## Changing something: recreate, not restart

Change a line in the file and run `docker compose up -d` again. Compose compares what is running with
what the file now says, and only touches what differs:

```text
[+] Running 2/2
 ✔ Container shop-db-1   Running
 ✔ Container shop-api-1  Started
```

The API's configuration changed, so its container was **recreated**: removed and created again. The
database was left alone. You therefore never need to `down` before `up` just to apply a change.

What `up` does *not* notice by itself:

- **Changed source code.** `up` builds an image only if none exists. Afterwards you need
  `up -d --build`, or watch mode ([lesson 4](/modules/05-compose/04-dev-loop)).
- **A newer version of an image tag.** Use `docker compose pull` and then `up -d`.
- **A mounted configuration file whose content changed.** The path is the same, so nothing differs. Run
  `docker compose restart proxy`.

This leads to a classic confusion. `docker compose restart` restarts the *existing* container with its
*old* settings. After editing `environment:` in the file, `restart` changes nothing. Use `up -d`.

## `image` or `build`?

- `image: postgres:17-alpine` uses a finished image and pulls it if necessary.
- `build: ./api` builds from a Dockerfile in that folder. Compose names the image after the project and
  the service, `shop-api`.
- **Both together** means: build it, and give it this name. That is useful if you want to push it with
  `docker compose push`.

The long form gives access to the build options from [module 02](/modules/02-building-images/):

```yaml
api:
  image: ghcr.io/acme/shop-api:dev
  build:
    context: ./api
    dockerfile: Dockerfile
    target: dev
    args:
      APP_VERSION: dev
```

Relative paths are resolved from the location of the Compose file, not from your current folder.

## Check the file before you run it

YAML depends on indentation, and mistakes are easy to miss. Ask Compose for its interpretation:

```bash
docker compose config
```

It prints the complete, resolved configuration, or an error with the location. With `-q` it is silent
when all is well, which is handy in CI. If a setting seems to have no effect, look here first.

## When Compose is the wrong tool

Compose controls containers on **one** Docker host. It does not move work to another machine when this
one fails, and it replaces a container by stopping the old one before starting the new one, which means
a short interruption. For development, CI and a small service on one server that is fine. If you need
several machines or updates without interruption, you want an orchestrator
([module 12](/modules/12-orchestration/)). You will still recognise nearly all of the concepts.

## ▶ Walkthrough

<SequencePlayer
  title="docker compose up, twice"
  :actors="[
    { id: 'you', label: 'you', icon: '🧑‍💻' },
    { id: 'compose', label: 'compose', icon: '🐙' },
    { id: 'docker', label: 'Docker', icon: '🐳' },
    { id: 'api', label: 'api', icon: '⚙️' },
    { id: 'db', label: 'db', icon: '🐘' },
  ]"
  :steps="[
    { from: 'you', to: 'compose', label: 'docker compose up -d', say: 'You run up in the project folder. Compose reads compose.yaml and determines the project name, shop.' },
    { from: 'compose', to: 'docker', label: 'build shop-api', say: 'There is no image for the api service yet, so Compose has it built from the Dockerfile. Postgres is pulled if it is missing.' },
    { from: 'compose', to: 'docker', label: 'create network + volume', say: 'It creates the network shop underscore default and the volume shop underscore pgdata.' },
    { from: 'docker', to: 'db', label: 'start shop-db-1', say: 'The api service depends on db, so the database container is started first.' },
    { from: 'docker', to: 'api', label: 'start shop-api-1', say: 'Then the API container follows on the same network.' },
    { from: 'api', to: 'db', label: 'connect db:5432', say: 'The API finds the database by its service name. No address and no published port is needed.' },
    { from: 'you', to: 'compose', label: 'edit environment, up -d', say: 'Later you change an environment variable of the API and run up again.' },
    { from: 'compose', to: 'docker', label: 'compare with running', say: 'Compose compares the file with the running containers. The database is unchanged, and the API differs.' },
    { from: 'docker', to: 'api', label: 'recreate shop-api-1', kind: 'event', say: 'Only the API container is removed and created again with the new setting. The database keeps running.' },
    { from: 'compose', to: 'you', label: 'db Running, api Started', kind: 'res', say: 'The output shows exactly that: db was already running, api was started.' },
  ]"
/>

## 🎬 Watch

<VideoEmbed id="SXwC9fSwct8" title="Ultimate Docker Compose Tutorial" author="TechWorld with Nana" />

## Common pitfalls

::: warning restart after editing the file
`docker compose restart` does not read the changed configuration. Use `docker compose up -d`, which
recreates what has changed.
:::

::: warning down -v out of habit
The `-v` deletes the named volumes in the file, including your database. Plain `down` is enough to
stop working for the day.
:::

::: warning Old code in the container
You changed the code, ran `up -d`, and see the old behaviour, because the existing image was reused. Add
`--build`.
:::

::: warning localhost between services
`PGHOST: localhost` points at the API container itself. In Compose too, the address of another service
is its name.
:::

## Quiz

<Quiz :questions="[
  { q: 'You changed a value under <code>environment:</code>. Which command applies it?', options: ['<code>docker compose restart api</code>', '<code>docker compose build api</code>', '<code>docker compose logs api</code>', '<code>docker compose up -d</code>'], answer: 3, explain: 'up compares the file with the running containers and recreates those that differ. restart reuses the existing container with its old settings.' },
  { q: 'What does <code>docker compose down</code> do to a named volume declared in the file?', options: ['It keeps it', 'It deletes it', 'It empties it', 'It backs it up'], answer: 0, explain: 'Only <code>down -v</code> removes volumes. Plain down removes containers and networks.' },
  { q: 'The service <code>db</code> has no <code>ports:</code>. Can the service <code>api</code> connect to it?', options: ['No, a port must be published first', 'Only through host.docker.internal', 'Yes, at db:5432', 'Yes, at localhost:5432'], answer: 2, explain: 'Services in a project share a network and reach each other by service name and container port. ports: is for access from the host.' },
  { q: 'What is the difference between <code>exec</code> and <code>run</code>?', options: ['There is none, run is an older name', 'exec uses the running container, run creates a new one', 'exec is for shells only, run for scripts only', 'exec needs a Dockerfile, run needs an image'], answer: 1, explain: 'Use exec to look into a running service and <code>run --rm</code> for one-off tasks with the same configuration.' },
  { q: 'You edited the source code of a service that uses <code>build:</code> and ran <code>up -d</code>. The old version is still running. Why?', options: ['The volume contains the old code', 'Compose waits for a new version number', 'up builds only if no image exists yet', 'The container must be paused first'], answer: 2, explain: 'Add <code>--build</code> to rebuild, or use watch mode during development.' },
]" />

## Key takeaways

- `compose.yaml` describes the **desired state**. `docker compose up -d` makes it real and changes only
  what differs.
- One **project** gets its own network, volumes and name prefix. Avoid `container_name:`.
- Services reach each other by **service name** and container port.
- After editing the file: **`up -d`**. After editing code: **`up -d --build`**. Not `restart`.
- **`down` keeps volumes, `down -v` deletes them.**
- `docker compose config` shows what Compose understood.
