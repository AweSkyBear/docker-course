# Secrets that stay secret

> After this lesson you can list the places where a secret leaks, deliver one to a container as a file, and
> rotate it without panic when it has got out anyway.

## Why it matters

A service crashes, and the error reporter does what it was built for: it sends the stack trace with the "context" to a dashboard
that forty people can open. The context contains all environment variables. `DATABASE_URL`, with user name and password, is now in the
dashboard, in its database, in its backups and in an e-mail notification.

Nobody made an obvious mistake. The secret was simply stored in a place that many programs consider harmless. Good secret handling
is mostly about choosing places that are not copied by accident.

## Where environment variables leak

Environment variables are popular because every platform supports them. As a home for secrets they have a design problem: they
are visible to everything around the process and are inherited by everything it starts.

| Path | How it happens |
| --- | --- |
| `docker inspect` | The value is part of the container's configuration. Everyone with Docker access can read it |
| Compose files and shell history | `PASSWORD=…` in a committed file or in `docker run -e PASSWORD=…` |
| Child processes | Every program the app starts receives a copy, including a converter with a security hole |
| `/proc/<pid>/environ` | Any bug that can read files can read the environment |
| Logs and error reports | Debug output, crash dumps and `printenv` in a start script |
| Image history | `ENV` and `ARG` in a Dockerfile are stored in the image for ever |

The first one takes five seconds to show:

```bash
docker run -d --name dc10-leak -e API_KEY=demo-not-real alpine:3.22 sleep 60
docker inspect --format '{{.Config.Env}}' dc10-leak
docker rm -f dc10-leak
```

```text
[API_KEY=demo-not-real PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin]
```

Is a variable therefore forbidden? No. For a small service on a platform that injects variables from an encrypted store, it is an accepted
compromise. But where you have the choice, a file is better, and with Compose you have the choice.

## Files in /run/secrets

A file has properties that a variable lacks: an owner and a mode, no inheritance by child processes, no appearance in `inspect`. And it can be
exchanged while the app runs. In Compose there are two steps, define and grant:

```yaml
services:
  api:
    image: ghcr.io/acme/api:1.4.2
    environment:
      DB_PASSWORD_FILE: /run/secrets/db_password   # a path, not a value
    secrets: [db_password]                         # grant

  db:
    image: postgres:17-alpine
    environment:
      POSTGRES_PASSWORD_FILE: /run/secrets/db_password
    secrets: [db_password]

secrets:
  db_password:
    file: ./secrets/db_password.txt                # define
```

Only services that list the secret can see it, as the file `/run/secrets/db_password`.

The `*_FILE` ending is a **convention** and not a Docker feature. The official Postgres, MySQL and MariaDB images support it: if `POSTGRES_PASSWORD_FILE` is
set, the start script reads the password from that path. Check the documentation of an image before you rely on it. In your own app it takes three
lines:

```js
function secret(name) {
  const file = process.env[`${name}_FILE`]
  return file ? readFileSync(file, 'utf8').trim() : process.env[name]
}
```

Do not forget the `trim()`. Editors add a newline at the end of the file, and "wrong password" is a tedious way to discover it.

### What Compose secrets are and are not

Be precise about what you get. With `file:`, Compose makes a **bind mount** of a file on your host:

- It is **not encrypted**. The file lies on the host's disk, protected by its permissions. Keep it out of Git and out of the build context
  (`.gitignore` *and* `.dockerignore`).
- `uid`, `gid` and `mode` in the long syntax have no effect for `file:` secrets. The file keeps the owner and mode it has on the host, so on Linux it must be readable
  for the container's user.
- With `environment:` as the source, Compose copies the value from a variable of your shell into the container. This suits CI, but it does not work with
  `read_only: true`, and Compose says so.

Swarm and Kubernetes have a `secrets` feature with similar names but other mechanics. Swarm encrypts them in its store and mounts them from memory. Kubernetes
stores them only base64-encoded unless encryption at rest is configured. Base64 is not encryption.

::: tip 🌉 Bridge
An `.env` file in a frontend build is the same trap: variables with a public prefix end up in the JavaScript bundle. In both cases the question is
not "how do I hide it" but "who receives a copy".
:::

## Secrets while building

A build needs secrets too, for example a token for a private package registry. `ARG` and `ENV` are wrong here, because both are visible in `docker history`
or in the provenance of the image. A `COPY` followed by `rm` leaves the file in a lower layer. BuildKit has a mount for this:

```dockerfile
RUN --mount=type=secret,id=npm_token,env=NPM_TOKEN npm ci
```

```bash
docker build --secret id=npm_token,env=NPM_TOKEN .
```

The value exists only while this one `RUN` is executing. [Module 07](/modules/07-buildkit/02-secrets-and-outputs) covers the details.

## When a secret gets out

Imagine a scanner finds a password in an image that was pushed last month. What do you do? Not this: delete the tag, rewrite the Git
history and hope. Copies exist in registries, caches, on laptops and in CI logs.

> A leaked secret is **no longer a secret**. Rotate it first, clean up second.

1. **Create** a new credential at the source (database, cloud, API provider).
2. **Deploy** it to the services that use it.
3. **Revoke** the old one. Without this step nothing has been gained.
4. **Look** at the logs of the source: was the old one used from somewhere unexpected?
5. **Clean up** the image or repository, and fix the cause.

To rotate without downtime, two credentials must be valid at the same time between steps 1 and 3. Many APIs allow two active keys for this. For
databases, create a second user. If your system accepts only one key at a time, you will discover it on the worst possible day, so try it on a
quiet one.

A mounted file helps here. The app can read it again, on a signal or for each new connection, and no container has to be recreated. One detail: a bind mount of
a single file follows the original file. If your editor saves by *replacing* the file, the container still sees the old one until it is recreated. Mount a directory if you
plan to rotate live.

### Finding leaks early

Scanners such as Gitleaks search Git history, and Trivy searches image layers for patterns of known tokens. Run one before the commit and one in CI. And check your own image by hand
at least once:

```bash
docker history --no-trunc my-image | grep -iE "token|secret|password"
docker run --rm --entrypoint sh my-image -c "find / -name '.env*' -o -name '*.pem' -o -name '.npmrc' 2>/dev/null"
```

## When files are not enough

Files on one server are fine for one server. With more machines and people, other questions appear: who read this secret, and when? How does it get to ten
hosts? Who changes it every month? This is what **secret managers** are for: HashiCorp Vault, OpenBao, AWS Secrets Manager, Google Secret Manager, Azure Key Vault and others.

| Need | Solution |
| --- | --- |
| Local development | Compose secrets with fake values |
| Secrets versioned in Git | SOPS with age: encrypted files, decrypted at deployment |
| Central control, audit, several hosts | A secret manager |
| Access to cloud services | **No secret**: an identity for the workload (IAM role, OIDC) |

The last row is the best one. If a CI job proves who it is with a short-lived OIDC token, there is no long-lived key that could leak. You used this in
[module 08](/modules/08-cicd/02-github-actions) if you deployed or pushed without a stored password. The same goes for a database credential from a manager that is valid
for one hour only: when it leaks, it is probably already dead.

## ▶ Walkthrough

<SequencePlayer
  title="A secret travels to the app, and is rotated"
  :actors="[
    { id: 'ops', label: 'you', icon: '🧑‍💻' },
    { id: 'host', label: 'host file', icon: '📄' },
    { id: 'app', label: 'api container', icon: '📦' },
    { id: 'db', label: 'database', icon: '🗄️' },
  ]"
  :steps="[
    { from: 'ops', to: 'host', label: 'write db_password.txt', say: 'The secret is stored in a file that is listed in gitignore and dockerignore and readable for few users.' },
    { from: 'host', to: 'app', label: 'mount at /run/secrets', say: 'Compose mounts the file only into services that were granted the secret.' },
    { from: 'app', to: 'app', label: 'read DB_PASSWORD_FILE', kind: 'self', say: 'The environment contains only a path. The app opens the file and removes the trailing newline.' },
    { from: 'app', to: 'db', label: 'connect', say: 'The password is used where it is needed, and is not in docker inspect or in the environment of child processes.' },
    { label: 'Password found in an old log file', over: ['ops', 'db'], say: 'Now an incident. Deleting the log is not enough, because nobody knows how many copies there are.' },
    { from: 'ops', to: 'db', label: 'create second user', say: 'First a new credential is created. Old and new are both valid for a short time.' },
    { from: 'ops', to: 'host', label: 'write the new password', say: 'The file gets the new value, and the service is recreated or reads the file again.' },
    { from: 'app', to: 'db', label: 'connect with the new user', kind: 'event', say: 'New connections use the new credential. No request failed.' },
    { from: 'ops', to: 'db', label: 'revoke the old user', say: 'Only this step makes the leaked password worthless.' },
  ]"
/>

## Common pitfalls

::: warning Committing .env "just for the demo"
Git keeps it for ever. Commit an `.env.example` with names and fake values, and ignore the real file from the first commit on.
:::

::: warning Logging the configuration at start
"Loaded config: {…}" is a popular line and a popular leak. Log the names of the settings, not their values.
:::

::: warning Believing that files stop an attacker in the app
Whoever can run code in the app can read what the app reads. Files reduce *accidental* copies. Against an intruder, only small permissions and a short lifetime of the
credential help.
:::

::: warning One password for all services
Give each service its own database user with only the rights it needs. Then a leak concerns one service, and rotation is a small job.
:::

## Quiz

<Quiz :questions="[
  { q: 'Which statement about <code>docker run -e API_KEY=...</code> is true?', options: ['The value is encrypted by the daemon', 'The value disappears after the start', 'Only root in the container can see it', 'Everyone who may use docker inspect can read it'], answer: 3, explain: 'It is a part of the container configuration. It also tends to stay in the shell history of the person who typed it.' },
  { q: 'What is <code>POSTGRES_PASSWORD_FILE</code>?', options: ['A convention that the image has to support', 'A feature of the Docker daemon', 'A variable that Compose replaces by the content', 'An encrypted form of POSTGRES_PASSWORD'], answer: 0, explain: 'The start script of the image reads the file. An image that does not know the convention ignores the variable.' },
  { q: 'You find a production password in a layer of a published image. What comes first?', options: ['Delete the tag from the registry', 'Rebuild the image without the password', 'Create a new password and revoke the old one', 'Make the repository private'], answer: 2, explain: 'Copies may exist anywhere. Only rotation makes them useless. The other steps are useful cleaning up afterwards.' },
  { q: 'How does Compose deliver a secret with <code>file:</code> as its source?', options: ['As an encrypted volume', 'As a bind mount of the host file', 'As an environment variable', 'As an additional image layer'], answer: 1, explain: 'So the permissions of the file on the host count, and nothing is encrypted.' },
  { q: 'What is the best way for a CI job to access a cloud account?', options: ['A long-lived key in a CI variable', 'A key baked into the runner image', 'A short-lived token in exchange for an OIDC identity', 'A key in a private Git repository'], answer: 2, explain: 'If no long-lived key exists, none can leak. The token expires soon after the job.' },
]" />

## Key takeaways

- Environment variables leak through `inspect`, child processes, logs and crash reports.
- Prefer files in `/run/secrets`, granted per service, together with the `*_FILE` convention.
- Compose secrets are bind mounts: no encryption, host permissions apply.
- For builds use `--mount=type=secret`, never `ARG`, `ENV` or `COPY` plus `rm`.
- A leaked secret is rotated, not hidden. Practise with two credentials that are valid in parallel.
- The best secret is one that does not exist: use workload identity and short lifetimes where you can.
