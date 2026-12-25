# CMD, ENTRYPOINT, ENV & ARG

> After this lesson you can control what starts in your container, let users pass arguments and settings, and
> run a small check before the program starts.

## Why it matters

You add an argument to `docker run`, and your program is gone: instead of starting with the argument, the container reports that a file was not
found. With another image, the same thing works fine. Elsewhere, somebody built one image for testing and another for production, only because an
address is different.

Both problems come from two pairs of instructions that look alike: `CMD` and `ENTRYPOINT` decide **what starts**, and `ARG` and `ENV` decide
**which values are available, and when**.

## Two ways to write a command

`CMD`, `ENTRYPOINT` and `RUN` accept two forms:

```dockerfile
CMD ["node", "server.mjs"]     # exec form: a JSON list
CMD node server.mjs            # shell form: plain text
```

They look equivalent, but they start different processes:

| | Exec form | Shell form |
| --- | --- | --- |
| Main process (PID 1) | `node server.mjs` | `/bin/sh -c "node server.mjs"` |
| Variables such as `$PORT` | Not replaced | Replaced by the shell |
| Signal from `docker stop` | Goes to your program | Goes to the shell, which may not pass it on |
| Needs a shell in the image | No | Yes |

The third row matters most. If the shell is the main process and does not forward the signal, your program never learns that it should stop. Docker
waits ten seconds and kills it.

**Use the exec form for `CMD` and `ENTRYPOINT`.** It is JSON, so it needs double quotes. With single quotes, Docker does not recognize it as a list and
silently treats it as shell form. For `RUN`, the shell form is normal, because there you want `&&` and variables.

## CMD: a default that can be replaced

`CMD` is a suggestion. Anything written after the image name replaces it **completely**:

```bash
docker run --rm hello-web                    # runs: node server.mjs
docker run --rm hello-web node --version     # runs: node --version
docker run --rm hello-web --version          # tries to run a program named --version
```

The last line is the problem from the introduction. The argument is not *added* to the command. It replaces it. (With images based on `node`, a helper
script catches this particular case and runs `node --version`. You will see how in a moment.)

If a Dockerfile contains several `CMD` lines, only the last one counts.

## ENTRYPOINT: the fixed part

`ENTRYPOINT` sets a program that always runs. What comes after the image name is then passed to it as **arguments**. That suits images that behave like a
command-line tool:

```dockerfile
FROM alpine:3.22
ENTRYPOINT ["ping"]
CMD ["-c", "3", "localhost"]
```

Together, they form the command: the entrypoint first, then `CMD` as default arguments.

```bash
docker run --rm pinger                      # ping -c 3 localhost
docker run --rm pinger -c 1 example.com     # ping -c 1 example.com
```

The second line replaces only the `CMD` part. All combinations at a glance:

| Dockerfile | `docker run image` | `docker run image A B` |
| --- | --- | --- |
| `CMD ["x", "y"]` | `x y` | `A B` |
| `ENTRYPOINT ["x"]` | `x` | `x A B` |
| `ENTRYPOINT ["x"]` and `CMD ["y"]` | `x y` | `x A B` |
| `ENTRYPOINT x` (shell form) | `/bin/sh -c "x"` | The same: `A B` and `CMD` are ignored |

Which one should you choose?

- **An application or a server**: `CMD` alone. It keeps the image easy to explore, because `docker run --rm -it image sh` simply works.
- **A tool**: `ENTRYPOINT` with the program, and `CMD` with default arguments.
- **An application that needs preparation**: `ENTRYPOINT` with a script, and `CMD` with the program. More on that below.

You can replace an entrypoint as well, but you have to say so explicitly. The flag goes before the image name, and takes only the program:

```bash
docker run --rm -it --entrypoint sh pinger
```

::: tip 🌉 Bridge
Think of a function with a default parameter: `ping(target = "localhost")`. `ENTRYPOINT` is the function, `CMD` is the default value, and what you write
after the image name is the argument that you pass.
:::

## ENV: values for the running program

`ENV` sets an environment variable that is stored in the image. It exists during the rest of the build and in every container:

```dockerfile
ENV PORT=3000
```

Your program reads it like any other variable. In JavaScript: `process.env.PORT`. The value is a **default**, and `-e` overrides it when the container
starts:

```bash
docker run -d -p 8080:4000 -e PORT=4000 hello-web
```

Note that the right side of `-p` has to change too, because the program now listens on a different port.

This gives you an important principle: **one image, many environments.** Do not build one image for testing and one for production. Build it once, and pass
in what differs: addresses, log level, feature switches. Then you deploy exactly what you tested.

A good application image follows three simple rules:

1. Provide sensible defaults with `ENV`, or in the code.
2. Read everything that differs between environments from variables.
3. Stop with a clear message if a required value is missing.

## ARG: values for the build

`ARG` declares a variable that exists **only while the image is being built**. You pass a value with `--build-arg`:

```dockerfile
FROM node:24-alpine
WORKDIR /app
COPY server.mjs .
ARG APP_VERSION=dev
ENV APP_VERSION=$APP_VERSION
CMD ["node", "server.mjs"]
```

```bash
docker build --build-arg APP_VERSION=1.4.2 -t hello-web:1.4.2 .
```

The program could not see the `ARG` on its own, since the build is over by the time it runs. The line `ENV APP_VERSION=$APP_VERSION` copies the value into a
variable that stays. This is the standard way to stamp an image with its version.

| | `ARG` | `ENV` |
| --- | --- | --- |
| Available during the build | Yes, after its line | Yes, after its line |
| Available in the container | **No** | **Yes** |
| Set from outside with | `docker build --build-arg` | `docker run -e` |
| Typical use | Versions, build options | Configuration with defaults |

Two details are good to know. If `ARG` and `ENV` have the same name, `ENV` wins from its line on. And an `ARG` **before** `FROM` can only be used in `FROM`
lines, for example to select the version of the base image:

```dockerfile
ARG NODE_VERSION=24
FROM node:${NODE_VERSION}-alpine
```

::: danger Neither is a place for secrets
`ENV` values are stored in the image, and anyone can read them with `docker image inspect`. `ARG` values can show up in `docker history`. A password in either
one has to be considered published. Pass secrets when the container starts. For secrets that the **build** needs, see
[Module 07](/modules/07-buildkit/02-secrets-and-outputs).
:::

## Entrypoint scripts

Sometimes something has to happen right before the program starts: check that a variable is set, write a configuration file, or wait for something. The usual
solution is a small shell script as the entrypoint. Official images such as Postgres, nginx and Node all do this.

Create `docker-entrypoint.sh`:

```sh
#!/bin/sh
set -e

if [ -z "$BOARD_TITLE" ]; then
  echo "BOARD_TITLE is required, for example: -e BOARD_TITLE=Quotes" >&2
  exit 1
fi

exec "$@"
```

And use it in the Dockerfile:

```dockerfile
COPY --chmod=755 docker-entrypoint.sh /usr/local/bin/
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "server.mjs"]
```

According to the table above, the container starts `docker-entrypoint.sh node server.mjs`. The script receives `node server.mjs` as its arguments, and the last
line brings everything together:

- `"$@"` means "all the arguments, exactly as they were passed";
- `exec` **replaces** the shell with that command instead of starting it as a child.

Because of `exec`, `node` becomes the main process and receives the signal from `docker stop`. Without it, the shell would stay in between and cause the same
ten-second delay as the shell form.

The rest is quickly explained. `set -e` ends the script at the first error. `>&2` writes to standard error. `--chmod=755` makes the script executable, which
matters on Windows, where files have no such permission.

Users can still run something else: `docker run --rm -e BOARD_TITLE=x image node --version` performs the check and then prints the version.

## ▶ Walkthrough

A container with an entrypoint script, from start to stop.

<SequencePlayer
  title="ENTRYPOINT script + CMD"
  :actors="[
    { id: 'user', label: 'You', icon: '🧑‍💻' },
    { id: 'daemon', label: 'Docker engine', icon: '🐳' },
    { id: 'script', label: 'Script', icon: '📜' },
    { id: 'app', label: 'node', icon: '🟢' },
  ]"
  :steps="[
    { from: 'user', to: 'daemon', label: 'docker run my-image', say: 'You start a container without a command and forget the required variable.' },
    { from: 'daemon', to: 'script', label: 'entrypoint.sh node server.mjs', say: 'The engine joins ENTRYPOINT and CMD. The script is the program, and the CMD values are its arguments.' },
    { from: 'script', to: 'user', label: 'BOARD_TITLE is required', kind: 'error', say: 'The script notices the missing variable, explains the problem and exits with code 1.' },
    { from: 'user', to: 'daemon', label: 'run -e BOARD_TITLE=Quotes', say: 'You try again, this time with the variable.' },
    { from: 'daemon', to: 'script', label: 'the script is process 1', say: 'The script starts as the main process of the container, and the check succeeds.' },
    { from: 'script', to: 'app', label: 'exec: node replaces the shell', say: 'With exec, the shell turns into node. There is still only one process, and it is still number 1.' },
    { from: 'user', to: 'daemon', label: 'docker stop', say: 'Later, you stop the container.' },
    { from: 'daemon', to: 'app', label: 'SIGTERM to process 1', kind: 'event', say: 'The signal reaches node directly, because no shell is in between.' },
    { from: 'app', to: 'daemon', label: 'exit code 0', kind: 'res', say: 'The server finishes its work and ends in a fraction of a second, instead of being killed after ten.' },
  ]"
/>

## Common pitfalls

::: warning Single quotes in the exec form
`CMD ['node', 'server.mjs']` is not valid JSON. Docker treats it as shell form, and the container fails with a confusing error such as
`[node,: not found`. Use double quotes.
:::

::: warning Expecting $PORT to work in the exec form
`CMD ["node", "server.mjs", "--port", "$PORT"]` passes the five characters `$PORT`, because no shell replaces them. Read the variable in your program instead.
:::

::: warning Windows line endings in a script
If a script was saved with CRLF, Linux looks for an interpreter called `sh` plus an invisible character. The error is misleading:
`exec /usr/local/bin/docker-entrypoint.sh: no such file or directory`. Save the file with LF, and add `*.sh text eol=lf` to `.gitattributes`.
:::

::: warning A new ENTRYPOINT discards the CMD of the base image
If your image sets `ENTRYPOINT`, the `CMD` inherited from the base image is reset. Write your own `CMD` below it.
:::

## Quiz

<Quiz :questions="[
  { q: 'An image has <code>ENTRYPOINT [&quot;ping&quot;]</code> and <code>CMD [&quot;localhost&quot;]</code>. What does <code>docker run image example.com</code> execute?', options: ['<code>example.com</code>', '<code>ping localhost example.com</code>', '<code>ping example.com</code>', '<code>ping localhost</code>'], answer: 2, explain: 'The entrypoint stays. What you write after the image name replaces only the CMD part.' },
  { q: 'Why is the exec form recommended for <code>CMD</code>?', options: ['Your program becomes the main process and receives signals', 'It is faster to type', 'It allows variables such as <code>$PORT</code>', 'It works only on Alpine'], answer: 0, explain: 'With the shell form, a shell is started first. It may not forward the stop signal, so the container is killed after ten seconds.' },
  { q: 'You declare <code>ARG VERSION=1</code> and nothing else. What does the running program see?', options: ['VERSION with the value 1', 'An empty VERSION', 'The value passed with <code>docker run -e</code> only at build time', 'No VERSION at all'], answer: 3, explain: 'ARG exists only during the build. Copy it into an ENV if the program needs it.' },
  { q: 'What does <code>exec</code> do in <code>exec &quot;$@&quot;</code>?', options: ['Runs the command twice', 'Replaces the shell with the command', 'Starts the command in the background', 'Makes the script executable'], answer: 1, explain: 'The command takes the place of the shell and keeps its process ID 1, so it receives signals directly.' },
  { q: 'Test and production use different database addresses. What is the best approach?', options: ['Build two images with different ENV values', 'Use <code>--build-arg</code> for each environment', 'Build one image and pass the address with <code>-e</code>', 'Edit the file with <code>docker exec</code>'], answer: 2, explain: 'With one image, you deploy exactly what you tested. Only the configuration differs.' },
]" />

## Key takeaways

- Use the **exec form** with double quotes for `CMD` and `ENTRYPOINT`, so that your program is process 1.
- `CMD` is a default that is replaced. `ENTRYPOINT` is fixed, and arguments are added to it.
- `ARG` is for the build, `ENV` is for the running container. Neither is for secrets.
- **One image, many environments**: pass differences with `-e` when the container starts.
- An entrypoint script prepares, then hands over with `exec "$@"`.
- Next: [give your image a proper name and share it](/modules/02-building-images/04-tags-and-pushing).
