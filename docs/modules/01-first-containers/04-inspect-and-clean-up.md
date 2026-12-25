# Lifecycle, logs, exec & cleanup

> After this lesson you can say what state a container is in and why, look inside it, interpret its exit
> code, and free up disk space without deleting something you need.

## Why it matters

You start a container with `-d`. Docker prints an ID, which looks like success. You open the browser and nothing is there.
`docker ps` shows an empty list. Did it start? Where did it go?

It started, failed, and stopped. Docker kept the evidence: the output, the exit code and the files are all still there. A
handful of commands is enough to read it, and once you know them, "it does not work" becomes "it exited with code 1
because a variable is missing".

## The life of a container

```text
           docker run
     ┌────────┴────────┐
  create             start               stop / kill,
     ▼                 ▼                 or the program ends
┌─────────┐       ┌─────────┐       ┌─────────┐      rm
│ Created │──────▶│ Running │──────▶│ Exited  │──────────▶ gone
└─────────┘       └─────────┘       └─────────┘
                       ▲                 │
                       └─────────────────┘
                              start
```

- **Created**: the container exists, but its program has not started. If a container stays in this state, starting it
  failed, for example because a port was taken.
- **Running**: the main process is alive.
- **Exited**: the main process has ended. The container's files, logs and settings are still there.
- **Removed**: gone, including everything the container wrote to its own files.

`docker run` is `docker create` and `docker start` in one step. A container can also be *paused* or *restarting*, but
you will meet those less often.

The step people forget is the last one. **Stopping is not removing.** `docker ps` shows only running containers. Add `-a` to
see all of them:

```bash
docker ps -a
```

```text
CONTAINER ID   IMAGE                COMMAND                  CREATED          STATUS                      PORTS     NAMES
4fda0760cbc6   postgres:17-alpine   "docker-entrypoint.s…"   11 seconds ago   Exited (1) 10 seconds ago             nopass
```

The *STATUS* column already tells you half the story. The number in brackets is the exit code.

::: tip 🌉 Bridge
Compare it with a program on your computer. Closing the program does not uninstall it or delete its settings. `stop` closes,
`rm` cleans up, and `docker image rm` uninstalls.
:::

## Read the output: docker logs

Whatever the main process prints is stored by Docker, also after the container has stopped:

```bash
docker logs web                  # everything
docker logs --tail 20 web        # the last 20 lines
docker logs -f web               # keep following, Ctrl+C to leave
docker logs --since 10m -t web   # the last 10 minutes, with timestamps
```

Pressing `Ctrl+C` while following ends only the *viewing*. The container keeps running.

`docker logs` shows standard output and standard error. If a program writes its log to a file inside the container, you will
not see it here. Official images are set up to print.

## Look inside: docker exec

`docker exec` starts an **additional** process in a running container:

```bash
docker exec web nginx -v          # one command
docker exec -it web sh            # a shell to look around in
```

Use `sh`, because small images often have no `bash`. When you leave the shell, the container keeps running: your shell was an
extra process, not the main one.

`exec` needs a **running** container. For one that has stopped, use the logs, or copy files out with `docker cp`, which
works in both states:

```bash
docker cp web:/etc/nginx/nginx.conf ./nginx.conf     # out of the container
docker cp ./index.html web:/usr/share/nginx/html/    # into the container
```

Copying into a container is handy for an experiment. The change is lost when the container is removed.

## Ask for the facts: docker inspect

`docker inspect` prints everything Docker knows about a container, as a long JSON document. With `--format` you pick out what
you need:

```bash
docker inspect --format "{{.State.Status}} {{.State.ExitCode}}" web
docker inspect --format "{{json .Config.Env}}" web
docker inspect --format "{{json .Mounts}}" web
```

The first command prints, for example, `running 0`. The text in double braces is a path into the JSON. When you do not know the
path, run `docker inspect web` once without `--format` and look for it.

Two more views answer common questions:

```bash
docker port web                  # which ports are published?
docker stats --no-stream web     # how much CPU and memory does it use?
```

```text
CONTAINER ID   NAME   CPU %     MEM USAGE / LIMIT     MEM %     NET I/O         BLOCK I/O     PIDS
a760cc49fbd6   web    0.00%     17.01MiB / 15.35GiB   0.11%     1.25kB / 126B   0B / 12.3kB   23
```

Without `--no-stream`, the table refreshes until you press `Ctrl+C`.

## Stop, kill and the ten seconds

`docker stop` is polite. It sends the main process a signal, normally `SIGTERM`, which means "please finish". A web server can
complete its current requests, and a database can close its files. If the process is still there after **10 seconds**, Docker sends
`SIGKILL`, which cannot be refused.

`docker kill` skips the polite part and sends `SIGKILL` immediately. Prefer `stop`, above all for databases.

Try this and count the seconds:

```bash
docker run -d --name sleeper alpine:3.22 sleep 600
docker stop sleeper
docker inspect --format "{{.State.ExitCode}}" sleeper
```

It takes about ten seconds and prints `137`. `sleep` does not react to `SIGTERM` when it is the main process of a container, so
Docker had to use force. When a container always takes ten seconds to stop, this is the reason. You will fix it in your own
programs in [Module 06](/modules/06-production-dockerfiles/03-signals-and-health).

## Exit codes tell you where to look

When a process ends, it returns a number. **0 means success**, and everything else means that something went wrong.

| Code | Meaning | Where to look |
| --- | --- | --- |
| `0` | The program finished normally | Was it meant to keep running? |
| `1`, `2`, … | The program reported an error | `docker logs` |
| `125` | Docker could not run the container | The error message: a wrong flag, a used name or port |
| `126` | The command exists but cannot be executed | File permissions |
| `127` | The command was not found | A typo, or a program that is not in the image |
| `137` | Killed with `SIGKILL` (128 + 9) | `docker stop` ran out of time, or too little memory |
| `143` | Ended by `SIGTERM` (128 + 15) | Usually a normal stop |

`0` surprises beginners most. `docker run -d alpine:3.22` exits at once with code 0. Nothing is broken: the default command is a
shell, and a shell without input has nothing to do.

### A method for "it does not stay up"

1. `docker ps -a`: does the container exist? What are its state and exit code?
2. `docker logs NAME`: what did the program say last?
3. `docker inspect NAME`: does it have the command, variables and mounts you intended?
4. Still unclear? Run it in the foreground without `-d`, or start a shell from the same image:
   `docker run --rm -it IMAGE sh`.

These four steps solve most beginner problems. [Module 11](/modules/11-operations/03-debugging) extends them.

## Clean up

Remove what you know you do not need, **by name**:

```bash
docker rm sleeper            # a stopped container
docker rm -f web             # stop it by force, then remove it
docker rm -v db              # also remove its anonymous volumes
docker image rm nginx:alpine # an image that no container uses
```

`-v` needs an explanation. Some images, such as Postgres and Redis, ask Docker for a volume for their data. If you do not name one,
Docker creates an **anonymous** volume, with a long random name. It stays behind after a plain `docker rm`. With `--rm` on
`docker run`, it is removed automatically. Volumes that you named yourself are never deleted by either.

First look at what uses the space:

```bash
docker system df
```

```text
TYPE            TOTAL     ACTIVE    SIZE      RECLAIMABLE
Images          16        12        1.716GB   327.4MB (19%)
Containers      13        8         25.01MB   49.15kB (0%)
Local Volumes   2         2         96.61MB   0B (0%)
Build Cache     112       0         511.4MB   511.4MB
```

Then there are the `prune` commands, which delete everything unused of one kind. They ask for confirmation. Read the question before
you type `y`:

| Command | Deletes | Risk |
| --- | --- | --- |
| `docker container prune` | All stopped containers | Low, but their logs and files are lost |
| `docker image prune` | Images without a tag that nothing uses | Low |
| `docker image prune -a` | **Every** image without a container | You download or build them again |
| `docker builder prune` | Unused build cache | The next builds are slower |
| `docker volume prune` | Unused anonymous volumes | May be data you wanted |
| `docker volume prune -a` | **All** unused volumes, named ones too | **High: your databases** |

Notice that "unused" means "no container refers to it". The database of a project you have not touched for a month is unused if you
removed its container.

::: danger The command that every forum recommends
`docker system prune -a --volumes` is often suggested to "fix" Docker. It removes all stopped containers, unused networks, every unused
image, the build cache and unused anonymous volumes, across **all** your projects. Use the specific commands above, starting with the
least risky.
:::

## ▶ Walkthrough

A container that will not stay up, diagnosed in four questions.

<SequencePlayer
  title="Why did my container stop?"
  :actors="[
    { id: 'you', label: 'You', icon: '🧑‍💻' },
    { id: 'daemon', label: 'Docker engine', icon: '🐳' },
    { id: 'box', label: 'postgres', icon: '🐘' },
  ]"
  :steps="[
    { from: 'you', to: 'daemon', label: 'run -d --name db postgres', say: 'You start a database in the background, but you forget to set a password.' },
    { from: 'daemon', to: 'box', label: 'create and start', say: 'The engine starts the container without complaint. It does not know what the program needs.' },
    { from: 'daemon', to: 'you', label: 'container id', kind: 'res', say: 'You get an id. This only means that the container was started, not that it works.' },
    { from: 'box', to: 'daemon', label: 'exit code 1', kind: 'error', say: 'Postgres notices the missing password, prints an explanation and ends. The container is now in the state exited.' },
    { from: 'you', to: 'daemon', label: 'docker ps -a', say: 'First question: what state is it in? You need the a flag, because the container is no longer running.' },
    { from: 'daemon', to: 'you', label: 'Exited (1)', kind: 'res', say: 'Code 1 means that the program itself reported an error, so the logs are the place to look.' },
    { from: 'you', to: 'daemon', label: 'docker logs db', say: 'Second question: what did it say last?' },
    { from: 'daemon', to: 'you', label: 'specify POSTGRES_PASSWORD', kind: 'res', say: 'The message names the missing variable. Diagnosis finished.' },
    { from: 'you', to: 'daemon', label: 'rm db, then run with -e', say: 'You cannot add a variable to an existing container, so you remove it and start a new one with the password.' },
    { from: 'daemon', to: 'box', label: 'running', kind: 'res', say: 'This time the main process keeps going, and so does the container.' },
  ]"
/>

## Common pitfalls

::: warning Looking only at docker ps
A crashed container is not in that list. Make `docker ps -a` your reflex when something is missing.
:::

::: warning Removing the container before reading its logs
`docker rm` deletes the evidence, and so does `--rm`. When something fails, read first and clean up afterwards.
:::

::: warning Repairing a container with exec
Installing a package or editing a file in a running container fixes this one container until it is replaced. Use `exec` to find the
cause, then change the image or the way you start the container.
:::

::: warning Pruning volumes to free up space
Images can be downloaded again. Data cannot. Before you prune volumes, run `docker volume ls` and make sure you know what each one is.
:::

## Quiz

<Quiz :questions="[
  { q: 'You started a container with <code>-d</code>, but <code>docker ps</code> does not list it. What is the best next command?', options: ['<code>docker ps -a</code>', '<code>docker pull</code>', '<code>docker system prune</code>', '<code>docker restart</code>'], answer: 0, explain: 'The container has probably exited. With <code>-a</code> you also see stopped containers and their exit codes.' },
  { q: 'A container shows <code>Exited (127)</code>. What is the likely cause?', options: ['It ran out of memory', 'It was stopped normally', 'The command does not exist in the image', 'The port was already in use'], answer: 2, explain: '127 means that the command was not found. Check for a typo, or for a program that this image does not contain.' },
  { q: 'What does <code>docker stop</code> do when the program does not react?', options: ['It waits for as long as it takes', 'It kills the program after 10 seconds', 'It deletes the container', 'It restarts Docker'], answer: 1, explain: 'Docker sends SIGTERM first. After the default grace period of 10 seconds, it sends SIGKILL, which gives exit code 137.' },
  { q: 'You press <code>Ctrl+C</code> while running <code>docker logs -f web</code>. What happens to the container?', options: ['It stops', 'It is removed', 'It restarts', 'It keeps running'], answer: 3, explain: 'You only end the viewer. The container belongs to the engine and does not notice.' },
  { q: 'Which command could delete the database of a project that you have not run for a while?', options: ['<code>docker container prune</code>', '<code>docker volume prune -a</code>', '<code>docker image prune</code>', '<code>docker builder prune</code>'], answer: 1, explain: 'It deletes every volume that no container refers to, including named ones. If you removed the container of the project, its volume counts as unused.' },
]" />

## Key takeaways

- Created → running → exited → removed. **Stopping keeps the container, removing deletes it.**
- When something is missing: `docker ps -a`, then `docker logs`, then `docker inspect`.
- `docker exec -it NAME sh` opens a shell in a **running** container. Use it to look, not to repair.
- `docker stop` asks politely and uses force after 10 seconds. Code 137 means killed, 127 means command not found.
- Clean up by name. Use `prune` one kind at a time, and be careful with volumes.
- Next: [put it all into practice in the lab](/modules/01-first-containers/lab).
