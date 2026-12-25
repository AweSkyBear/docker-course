# docker run, flag by flag

> After this lesson you can read a long `docker run` command, choose the flags you need, and find out
> what an unfamiliar image expects from you.

## Why it matters

Sooner or later, a README hands you something like this:

```bash
docker run -d --name db -p 127.0.0.1:5432:5432 -e POSTGRES_PASSWORD=secret -v dbdata:/var/lib/postgresql/data postgres:17-alpine
```

You can paste it and hope. But when port 5432 is taken, or you want a second database, you have to know which part to
change. There are over a hundred flags for `docker run`. About eight of them cover daily work, and this lesson goes
through those eight.

## The shape of the command

```text
docker run [flags] IMAGE [command]
           ───┬───  ──┬──  ───┬───
       how to run it  what   replaces the
                             default command
```

**Order matters.** Everything before the image name is for Docker. Everything after it is passed to the container.
This is a classic mistake:

```bash
docker run nginx:alpine -p 8080:80      # wrong: -p is given to the container
docker run -p 8080:80 nginx:alpine      # right
```

## Foreground, background and -d

Start a web server without any flags:

```bash
docker run nginx:alpine
```

Your terminal now shows the server's log and does not return. The container runs in the **foreground**. Press `Ctrl+C`
to stop it.

For a server you usually want `-d` (*detached*), which runs it in the background:

```bash
docker run -d nginx:alpine
```

Docker prints a long container ID and gives your terminal back. The output still exists: you read it with
`docker logs`.

Use the foreground for short commands, and when you want to watch something fail. Use `-d` for anything that should keep
running.

## A name you can remember: --name

Without a name, Docker invents one, such as `quirky_hopper`. Choose your own so that later commands are readable:

```bash
docker run -d --name web nginx:alpine
docker stop web
```

A name can be used by only one container at a time, and **stopped containers count**. If you see
`The container name "/web" is already in use`, remove the old one with `docker rm web`.

## Remove it afterwards: --rm

A container that has finished is not deleted. It stays, stopped, with its files and logs. That is useful for finding out
what went wrong and annoying for one-off commands. `--rm` deletes the container as soon as it stops:

```bash
docker run --rm node:24-alpine node --version
```

```text
v24.24.0
```

You just used Node without installing it, and nothing is left behind except the image. This is a good way to try a tool or
check how another version behaves.

Do not combine `--rm` with a container you may need to investigate. Its logs disappear with it.

## A shell inside: -it

Some programs want to talk to you: a shell, a database client, a language prompt. They need two flags, nearly always
written together:

- `-i` (*interactive*) keeps your keyboard connected to the program;
- `-t` (*tty*) gives the program a terminal, so that prompts and colours work.

```bash
docker run --rm -it alpine:3.22 sh
```

The prompt changes to `/ #`. You are now typing inside the container. Try `ls /`, `whoami` and `hostname`, then type
`exit`. The shell was the container's main process, so the container stops, and `--rm` deletes it.

Without `-it`, the shell finds no input and exits immediately. If a container that should give you a prompt just ends,
look for these two flags.

## Reach it from outside: -p

A container has its own network. A web server inside listens on port 80 *of the container*, and your browser cannot
reach that. `-p` **publishes** a port. It connects a port on your computer to a port in the container:

```bash
docker run -d --name web -p 8080:80 nginx:alpine
```

```text
-p 8080:80
   ──┬─ ─┬
     │   └─ container port: decided by the program in the image
     └───── host port: decided by you
```

Open `http://localhost:8080` and you see the nginx welcome page. The order is always **host first, container second**. If
8080 is taken, change the left number only: `-p 8081:80`. The right number has to match the program.

By default, a published port accepts connections from other computers that can reach yours, not only from your own. For
databases and anything private, limit it to your machine:

```bash
docker run -d --name db -p 127.0.0.1:5432:5432 -e POSTGRES_PASSWORD=not-a-real-secret postgres:17-alpine
```

[Module 04](/modules/04-networking/01-ports-and-localhost) covers ports properly.

## Configure it: -e

Images are made for many users, so they need a way to accept settings. The usual one is **environment variables**, and
`-e` sets them:

```bash
docker run --rm -e COLOR=green alpine:3.22 env
```

```text
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
HOSTNAME=55697e6d8c2e
COLOR=green
HOME=/root
```

Which variables have an effect depends on the program. `POSTGRES_PASSWORD` means something to the Postgres image and nothing
to nginx. Docker does not warn you about a misspelled name.

The environment is set when the container is **created**. To change a variable, remove the container and run a new one. For a
long list, put the variables in a file with one `NAME=value` per line, and use `--env-file settings.env`.

::: tip 🌉 Bridge
Think of a container as a function call. The image is the function, `-e` passes the arguments, and `-p` decides where the
result is available. To change an argument, you call the function again.
:::

## Share files: -v

By default, a container sees none of your files. `-v` connects a place outside to a folder inside. There are two common
forms:

```bash
# a folder on your computer (a bind mount)
docker run -d --name site -p 8080:80 -v "${PWD}/page:/usr/share/nginx/html:ro" nginx:alpine

# storage managed by Docker (a named volume)
docker run -d --name db -e POSTGRES_PASSWORD=not-a-real-secret -v dbdata:/var/lib/postgresql/data postgres:17-alpine
```

The first form serves your own `page` folder, and `:ro` makes it read-only for the container. The second keeps the database
files when the container is removed. `${PWD}` is your current folder and works in both bash and PowerShell. Keep the quotes,
in case the path contains spaces.

The left side tells the two apart: a **path** is a bind mount, and a plain **name** is a volume. This is only a preview.
[Module 03](/modules/03-data/) is all about data.

## Run something else: the command

An image has a default command. Whatever you write after the image name replaces it:

```bash
docker run --rm alpine:3.22 echo "hello from a container"
docker run --rm postgres:17-alpine postgres --version
```

The second command uses the Postgres image without starting a database server. It just prints a version.

Only programs that exist **in the image** can run. Alpine does not contain `curl`:

```bash
docker run --rm alpine:3.22 curl --version
```

The error is long, but the end of it says what matters: `exec: "curl": executable file not found in $PATH`.

Some images treat your command as arguments for a fixed program. That is the difference between CMD and ENTRYPOINT, and
[Module 02](/modules/02-building-images/03-cmd-entrypoint-env) explains it.

## Start again automatically: --restart

By default, a container that stops stays stopped, even after a reboot. A restart policy changes that:

```bash
docker run -d --name web --restart unless-stopped -p 8080:80 nginx:alpine
```

With `unless-stopped`, Docker starts the container again after a crash, and when Docker itself starts, until you stop it
yourself. You rarely need this on a laptop. [Module 11](/modules/11-operations/04-reliability-and-disk) compares the policies.
It cannot be combined with `--rm`.

## What does this image expect?

Every image has its own ports, variables and folders. There are two ways to find them.

**Read its page on Docker Hub.** The pages of official images follow a pattern. Look for:

1. *How to use this image*, with a minimal command that works;
2. *Environment Variables*, and which of them are required;
3. where data is stored, usually under a heading about persisting data;
4. the list of tags.

**Ask the image itself:**

```bash
docker image inspect --format "{{json .Config}}" postgres:17-alpine
```

The output is a single line of JSON. The interesting parts look like this:

```text
"ExposedPorts":{"5432/tcp":{}}
"Entrypoint":["docker-entrypoint.sh"]
"Cmd":["postgres"]
"Volumes":{"/var/lib/postgresql/data":{}}
```

This tells you the port for the right side of `-p`, the default command, and where the data is. It does **not** tell you that
`POSTGRES_PASSWORD` is required. Only the documentation, or the error message, does.

## The flags on one page

| Flag | Meaning | Typical use |
| --- | --- | --- |
| `-d` | Run in the background | Servers |
| `--name web` | Choose the name | Everything you will refer to later |
| `--rm` | Delete the container when it stops | One-off commands |
| `-it` | Connect your terminal | Shells and prompts |
| `-p 8080:80` | Publish a port, host:container | Reaching a server from your browser |
| `-e NAME=value` | Set an environment variable | Settings |
| `-v source:/path` | Connect a folder or volume | Data and source code |
| `--restart unless-stopped` | Start again automatically | Long-running services on a server |

Now read the command from the beginning of the lesson again: a background container named `db`, reachable only from this
computer on 5432, with a password, and with its data in a volume named `dbdata`.

## ▶ Walkthrough

What happens when you open a page that is served by a container?

<SequencePlayer
  title="docker run -d -p 8080:80, then a request"
  :actors="[
    { id: 'you', label: 'Terminal', icon: '⌨️' },
    { id: 'daemon', label: 'Docker engine', icon: '🐳' },
    { id: 'browser', label: 'Browser', icon: '🌐' },
    { id: 'nginx', label: 'nginx, port 80', icon: '📦' },
  ]"
  :steps="[
    { from: 'you', to: 'daemon', label: 'run -d -p 8080:80 nginx:alpine', say: 'You ask for a background container and connect port 8080 on your computer to port 80 in the container.' },
    { from: 'daemon', to: 'nginx', label: 'create and start', say: 'The engine creates the container, gives it its own network, and starts nginx. It listens on port 80 inside the container.' },
    { from: 'daemon', to: 'daemon', label: 'reserve host port 8080', kind: 'self', say: 'The engine takes port 8080 on your computer. If another program already uses it, the command fails here.' },
    { from: 'daemon', to: 'you', label: 'container id', kind: 'res', say: 'Because of the d flag, you get the container id and your prompt back. The container keeps running.' },
    { from: 'browser', to: 'daemon', label: 'GET localhost:8080', say: 'Your browser connects to port 8080 on your own computer. It knows nothing about containers.' },
    { from: 'daemon', to: 'nginx', label: 'forward to port 80', say: 'Docker passes the connection to port 80 in the container.' },
    { from: 'nginx', to: 'browser', label: '200 OK, welcome page', kind: 'res', say: 'nginx answers, and the reply travels back the same way.' },
    { from: 'browser', to: 'nginx', label: 'GET localhost:80', kind: 'error', say: 'Port 80 on your computer was not published, so this request does not reach the container.' },
  ]"
/>

## Common pitfalls

::: warning Flags after the image name
`docker run nginx:alpine -d` does not run in the background. It passes `-d` to the container. If a flag seems to be ignored,
check its position.
:::

::: warning Swapping the port numbers
`-p 80:8080` for nginx connects to a port on which nothing is listening. The browser reports an empty reply or a reset
connection. Host first, container second.
:::

::: warning Trying to change a flag with docker start
`docker start` starts the existing container with its original settings. A new port or variable needs a new container: `docker rm`,
then `docker run`.
:::

::: warning Typing real secrets on the command line
Values given with `-e` end up in your shell history and are visible with `docker inspect`. That is acceptable for a throwaway
password on your laptop, and not for production. [Module 10](/modules/10-security/03-secrets) shows better ways.
:::

## Quiz

<Quiz :questions="[
  { q: 'Port 8080 is taken on your computer. How do you run nginx on 9000 instead?', options: ['<code>-p 80:9000</code>', '<code>-p 9000:9000</code>', '<code>-p 8080:9000</code>', '<code>-p 9000:80</code>'], answer: 3, explain: 'The host port is on the left and yours to choose. nginx still listens on port 80 in the container.' },
  { q: 'What does <code>docker run nginx:alpine --name web</code> do?', options: ['Passes <code>--name web</code> to the container', 'Starts nginx in a container named web', 'Renames an existing container', 'Pulls an image named web'], answer: 0, explain: 'Everything after the image name belongs to the container. Flags for Docker have to come before it.' },
  { q: 'You run <code>docker run -d alpine:3.22 sh</code> and the container stops at once. Why?', options: ['Alpine has no shell', 'The image is damaged', 'The shell has no input, so it exits', 'A port was not published'], answer: 2, explain: 'Without <code>-it</code> there is no terminal attached. The shell reaches the end of its input and ends, and the container ends with it.' },
  { q: 'You want to change an environment variable of a running container. What do you do?', options: ['Use <code>docker start -e</code>', 'Remove it and run a new container', 'Edit the image', 'Restart Docker'], answer: 1, explain: 'The environment is fixed when the container is created. Replacing the container is the normal way to change it.' },
  { q: 'When is <code>--rm</code> a poor choice?', options: ['When you print a version number', 'When you run a one-off script', 'When you try a new tool', 'When you need the logs after a crash'], answer: 3, explain: 'The container and its logs are deleted when it stops, which removes the evidence you need.' },
]" />

## Key takeaways

- The shape is `docker run [flags] IMAGE [command]`. Flags for Docker go **before** the image.
- `-d` for servers, `-it` for shells, `--rm` for one-off commands, `--name` for everything you will refer to again.
- `-p host:container` publishes a port. Add `127.0.0.1:` to keep it on your machine.
- `-e` passes settings, `-v` connects files. Both are fixed when the container is created.
- Read the image's page on Docker Hub, and use `docker image inspect` to see its port, command and data folder.
- Next: [what happens after run](/modules/01-first-containers/04-inspect-and-clean-up).
