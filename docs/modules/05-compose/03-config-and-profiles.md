# Config, profiles & multiple files

> After this lesson you can say where every value in a container comes from, keep optional services out
> of the way, and adapt one Compose file to several situations without copying it.

## Why it matters

You set `LOG_LEVEL=debug` in the `.env` file. The API keeps logging at `info`. You put it into `api.env`,
and still nothing. You add it in a third place, and now it works, and nobody dares to delete the other
two.

At the same time the project has collected `docker-compose.yml`, `docker-compose.dev.yml`,
`docker-compose.dev2.yml` and `docker-compose.ci.yml`, which were identical a year ago. Both problems
have the same solution: a small set of rules for how Compose assembles its configuration.

## Two files that look the same: `.env` and `env_file`

This is the source of most of the confusion, so let us be precise.

**`.env` fills in the Compose file.** Compose reads a file named `.env` next to `compose.yaml` and uses
it to replace `${...}` in the YAML. This is called **interpolation**. The variables do *not* end up in
your containers by themselves.

**`env_file:` fills the container.** It names a file whose variables are passed to that one service.
They are *not* available for `${...}` in the YAML.

```text
# .env                      # api.env
TAG=1.4.2                   LOG_LEVEL=debug
DB_PASSWORD=demo-only       FEATURE_X=on
```

```yaml
services:
  api:
    image: shop-api:${TAG:-dev}        # from .env: becomes shop-api:1.4.2
    env_file: api.env                  # LOG_LEVEL and FEATURE_X go into the container
    environment:
      PGPASSWORD: ${DB_PASSWORD}       # from .env, passed on explicitly
```

The container sees `LOG_LEVEL`, `FEATURE_X` and `PGPASSWORD`. It does not see `TAG` or `DB_PASSWORD`.

### Which value wins?

If the same variable is set for a container in several places, the first match in this list counts:

| Priority | Source |
| --- | --- |
| 1 | `docker compose run -e KEY=value` |
| 2 | `environment:` in the Compose file |
| 3 | `env_file:` |
| 4 | `ENV` in the image's Dockerfile |

For `${...}` in the YAML there is a separate, short list: your **shell** wins over the **`.env` file**.
So `TAG=1.5.0 docker compose up -d` overrides the file once. (In PowerShell: `$env:TAG='1.5.0'` first,
and then the command.) The reverse is a trap: a variable you exported in this terminal hours ago
quietly beats your `.env` file.

### Defaults and required values

| You write | Result |
| --- | --- |
| `${TAG}` | The value, or an empty string and a warning if it is not set |
| `${TAG:-dev}` | The value, or `dev` if it is unset or empty |
| `${DB_PASSWORD:?set DB_PASSWORD in .env}` | The value, or Compose stops with your message |
| `$$` | A literal dollar sign |

The third form deserves to be used more. Compare a database with an empty password to this:

```text
error while interpolating services.api.environment.PGPASSWORD: required variable DB_PASSWORD is missing a value: set DB_PASSWORD in .env
```

A good division of labour: harmless settings get a default, so that the project starts immediately after
cloning. Values that must be chosen deliberately use `:?`. Commit an `.env.example` with all the
variables, and put `.env` in `.gitignore`.

### Ask Compose

Do not guess. Look at the result:

```bash
docker compose config
```

You see the file as Compose understands it, with all variables replaced, all files merged and the
contents of `env_file` included. What is not in there does not reach the container.

::: warning The output contains your passwords
`docker compose config` prints resolved secrets in plain text, and `docker compose config --environment`
even lists your entire shell environment, including any tokens in it. Do not paste either into a ticket.
:::

::: tip 🌉 Bridge
Think of `compose.yaml` as a function. `.env` and your shell supply its *arguments*, with defaults in
the signature. `environment:` and `env_file:` are part of the *return value*. An argument that the
function does not use never shows up in the result. And `docker compose config` is the
`console.log` of the return value.
:::

## Profiles: optional services

A database browser is useful, but not everybody needs it every day. A service with a **profile** starts
only when asked for:

```yaml
adminer:
  image: adminer:5
  profiles: [tools]
  ports:
    - '127.0.0.1:8081:8080'
```

```bash
docker compose up -d                     # without adminer
docker compose --profile tools up -d     # with adminer
docker compose run --rm seed             # naming a service also activates it
```

Services without a profile always start. Put the core of the application there, and use profiles for
tools, monitoring and jobs that you trigger by hand. `COMPOSE_PROFILES=tools` in your personal `.env`
turns a profile on permanently for you alone.

When cleaning up, remember to name the profile again: `docker compose --profile tools down`. A plain
`down` leaves the containers of inactive profiles running, and then the network cannot be removed
because it is still in use. `--profile "*"` stands for all of them.

A service in the core must not depend on one in a profile, because the dependency would be missing in
the normal case.

## Override files: one base, several situations

If a file named `compose.override.yaml` lies next to `compose.yaml`, Compose reads **both** and merges
them. That is ideal for development:

```yaml
# compose.yaml: true everywhere
services:
  api:
    build: ./api
    environment:
      LOG_LEVEL: info
    ports:
      - '3000:3000'
```

```yaml
# compose.override.yaml: development only, merged automatically
services:
  api:
    command: ['node', '--watch', 'src/server.mjs']
    environment:
      LOG_LEVEL: debug
    ports:
      - '127.0.0.1:9229:9229'
```

As soon as you name files with `-f`, *only* those are used. That gives you a clean switch:

```bash
docker compose up -d                                           # base + override: development
docker compose -f compose.yaml up -d                           # base only
docker compose -f compose.yaml -f compose.prod.yaml up -d      # base + production
```

### How merging works

| Type of setting | Rule | In the example |
| --- | --- | --- |
| Single values (`image`, `command`) | The later file **replaces** | `command` comes from the override |
| Mappings (`environment`, `labels`) | Merged **by key**, the later file wins | `LOG_LEVEL` is `debug` |
| Lists (`ports`) | **Added together** | Both 3000 and 9229 are published |
| `volumes` | Merged by the path in the container | Same target path: replaced |

The rule for lists surprises people: you cannot *remove* a port by leaving it out of the later file. Two
YAML tags help. `!override` replaces the entire value, and `!reset` removes it:

```yaml
services:
  api:
    ports: !override
      - '127.0.0.1:8443:3000'
  db:
    ports: !reset []
```

Because this cannot always be seen at a glance, `docker compose -f ... -f ... config` is an excellent
check before a deployment.

## Reuse within and between files

**Anchors and `x-` fields.** YAML can name a block and use it again. Compose ignores top-level keys that
start with `x-`, so they are a good place for shared pieces:

```yaml
x-api: &api
  build: ./api
  environment: &api-env
    PGHOST: db
    PGDATABASE: shop

services:
  api:
    <<: *api
    environment:
      <<: *api-env
      PORT: '3000'
  migrate:
    <<: *api
    command: ['node', 'src/migrate.mjs']
```

`&` gives a name, `*` refers to it, and `<<:` inserts the contents. Note the second `<<:` under
`environment`. The insertion is shallow: if you wrote `environment:` with only `PORT`, it would replace
the shared block completely.

**`include`** brings in another Compose file as a finished unit. Its relative paths continue to be
resolved from its own folder. This suits teams in which each component maintains its own file:

```yaml
include:
  - ../payments/compose.yaml
```

If the same service exists in both files, Compose reports an error rather than merging silently.

**`extends`** takes over the settings of a *single* service from a different file:

```yaml
services:
  api:
    extends:
      file: common.yaml
      service: node-base
```

| You want to | Use |
| --- | --- |
| Change settings for an environment | An override file |
| Make services optional | A profile |
| Avoid repetition in one file | An anchor |
| Start another team's complete stack as well | `include` |
| Share a basic definition between files | `extends` |

Start with none of them. A file of 60 lines with some repetition is easier to read than one of 40 lines
with four layers of indirection.

## Secrets and configs

Environment variables are convenient for passwords, and leaky: they are visible in `docker inspect`, in
crash reports, and to every child process. Compose can hand over a secret as a **file** instead:

```yaml
services:
  db:
    image: postgres:17-alpine
    environment:
      POSTGRES_PASSWORD_FILE: /run/secrets/db_password
    secrets: [db_password]

secrets:
  db_password:
    file: ./secrets/db_password.txt
```

The file appears in the container under `/run/secrets/db_password`, only in the services that list it.
Many official images accept variables that end in `_FILE` for this purpose, and in your own application
you read the file. Compose does not encrypt anything here: the secret is still a plain file on your
machine, so keep it out of Git. [Module 10](/modules/10-security/03-secrets) looks at this in depth.

**`configs:`** works the same way for non-secret files such as an `nginx.conf`. The difference from a
bind mount is mostly one of clarity, and that a config can also be written directly in the YAML with
`content:`.

## ▶ Walkthrough

<SequencePlayer
  title="Where does LOG_LEVEL come from?"
  :actors="[
    { id: 'shell', label: 'shell + .env', icon: '⌨️' },
    { id: 'compose', label: 'compose', icon: '🐙' },
    { id: 'files', label: 'YAML files', icon: '📄' },
    { id: 'box', label: 'api container', icon: '📦' },
  ]"
  :steps="[
    { from: 'compose', to: 'files', label: 'read compose.yaml', say: 'Compose reads the base file. It says: LOG_LEVEL is dollar LOG_LEVEL, with info as the default.' },
    { from: 'compose', to: 'shell', label: 'LOG_LEVEL set in the shell?', say: 'For the placeholder, Compose first asks your shell.' },
    { from: 'shell', to: 'compose', label: 'no, but .env says warn', kind: 'res', say: 'The shell has no such variable, but the dot env file says warn. The placeholder becomes warn.' },
    { from: 'compose', to: 'files', label: 'read compose.override.yaml', say: 'Next comes the override file, because it exists and you did not use the f flag.' },
    { from: 'files', to: 'compose', label: 'environment: LOG_LEVEL debug', kind: 'res', say: 'The override sets the same key to debug. Mappings are merged by key and the later file wins, so the value is now debug.' },
    { from: 'compose', to: 'files', label: 'read api.env (env_file)', say: 'The env file of the service contains LOG_LEVEL as well, this time with the value trace.' },
    { label: 'environment beats env_file', over: ['compose', 'files'], say: 'The environment section has priority over env file, so trace is ignored.' },
    { from: 'compose', to: 'box', label: 'LOG_LEVEL=debug', kind: 'event', say: 'The container starts with debug. The dot env file did have an effect, but it was overridden along the way.' },
    { label: 'docker compose config shows it', over: ['shell', 'box'], say: 'You do not have to work this out in your head. Docker compose config prints the final value.' },
  ]"
/>

## Common pitfalls

::: warning Expecting .env inside the container
A variable in `.env` that is not used in the YAML has no effect anywhere. Pass it on under
`environment:`, or use `env_file:`.
:::

::: warning Dollar signs in passwords
In `.env`, an unquoted `p$ss` is interpolated and becomes `p`. Put single quotes around the value:
`DB_PASSWORD='p$ss'`.
:::

::: warning The development override on the server
A plain `docker compose up` also loads `compose.override.yaml` in production, if it was copied there,
together with its debugger port. Name the files on servers explicitly with `-f`.
:::

::: warning Changing DB_PASSWORD later
The database keeps the password it was created with. The API then uses the new one and is rejected. See
[module 03](/modules/03-data/03-databases-and-backups).
:::

## Quiz

<Quiz :questions="[
  { q: 'You write <code>LOG_LEVEL=debug</code> in <code>.env</code> and nothing else. What does the container see?', options: ['LOG_LEVEL=debug', 'Nothing, unless the YAML uses the variable', 'LOG_LEVEL with an empty value', 'It depends on the image'], answer: 1, explain: '.env only supplies values for placeholders in the Compose file. You have to pass the variable on under environment: or with env_file:.' },
  { q: 'A variable is set in both <code>environment:</code> and <code>env_file:</code>. Which one wins?', options: ['The one from env_file', 'The one that comes last in the file', 'Compose reports an error', 'The one from environment'], answer: 3, explain: 'Priority from high to low: run -e, environment, env_file, ENV in the image.' },
  { q: 'The base file publishes port 3000. The override lists only port 9229. Which ports are published?', options: ['Both of them', 'Only 9229', 'Only 3000', 'None, because of a conflict'], answer: 0, explain: 'Lists such as ports are added together when files are merged. Use the tag !override to replace the list.' },
  { q: 'How do you add Adminer without starting it for everybody?', options: ['Comment it out in the file', 'Give it a very high port number', 'Give it a profile, for example tools', 'Set restart to no'], answer: 2, explain: 'Services with a profile start only with <code>--profile tools</code>, or when you name them directly.' },
  { q: 'What is the purpose of <code>${DB_PASSWORD:?set it in .env}</code>?', options: ['It uses the text as the default password', 'It asks for the password interactively', 'It hides the password in the output of config', 'It stops with a message if the variable is missing'], answer: 3, explain: 'A clear error at startup is better than an empty password. For a default value you would write <code>:-</code>.' },
]" />

## Key takeaways

- **`.env`** fills placeholders in the YAML. **`env_file:`** and **`environment:`** fill the container.
- Priority in the container: `run -e`, `environment`, `env_file`, image `ENV`. For placeholders, the shell
  beats `.env`.
- Defaults with **`:-`** for harmless settings, **`:?`** for values that must be set.
- **Profiles** for optional services, **override files** for environments, anchors for repetition.
- When merging, lists are **added**, and single values are replaced.
- When in doubt: **`docker compose config`**, but keep its output private.
