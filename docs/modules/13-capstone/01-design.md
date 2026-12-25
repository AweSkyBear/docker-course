# Requirements & container design

> After this lesson you can turn a list of requirements into images, networks, volumes and secrets, and write down why
> you chose each one.

## Why it matters

The tempting way to start is to open an editor and write `services:`. Twenty minutes later everything runs, everything
shares one network, the database password is in the file, and the API can open connections to anywhere. None of that
was decided. It just happened, because it was the shortest path to a green terminal.

Changing it later is expensive. Splitting a network means finding out who secretly depended on it. Moving a volume means
moving data. So spend an hour with a text file first. For Dockyard the questions are few: what are the processes, who
may talk to whom, what must survive, and what must stay secret?

## Requirements

**What it does**

1. An admin adds a URL with a name, removes it, or asks for a check right now.
2. Every URL is requested once a minute. Any status from 200 to 399 counts as up.
3. Anyone who can open the page sees the current state and the uptime of the last 24 hours.

**How well it does it**

| Requirement | Consequence for the containers |
| --- | --- |
| Runs on one small server, 1 GB of memory is enough | Compose, not a cluster. Memory limits on every service |
| A slow target must not slow down the page | Checks run in their own process, not inside a request |
| Losing Redis must not take the board down | Redis is a cache and a hint, never the only copy of anything |
| A restart loses no results | Results live in PostgreSQL on a named volume. Processes exit cleanly |
| Going back to the previous version takes one command | Immutable image tags and backward-compatible migrations |
| Users type in URLs that our server then requests | A security problem by design. See [below](#the-dangerous-feature) |

## From processes to containers

List the processes first. Each long-running process gets its own container, so it can fail, restart, scale and be
limited on its own.

| Process | Lives | Image |
| --- | --- | --- |
| Web server for the static page and `/api/` | always | `dockyard-proxy`: unprivileged nginx plus our config and files |
| API | always | `dockyard-app` |
| Worker | always | `dockyard-app`, different command |
| Migration | seconds, on every deploy | `dockyard-app`, different command |
| PostgreSQL, Redis | always | official images, unmodified |

The API, the worker and the migration share `db.mjs`, `config.mjs` and `node_modules`. Building three images would
triple the work and allow a fourth problem: an API and a worker from different commits that disagree about the
schema. **One image, three commands** makes the version of the whole application a single tag.

::: tip 🌉 Bridge
Think of `package.json` scripts: one repository, `npm run api` and `npm run worker`. The image is the repository with
everything installed, and `command:` in Compose picks the script.
:::

## Networks: write the reachability matrix first

Do not start with network names. Start with a table of who needs to open a connection to whom.

| from ↓ to → | proxy | api | db | cache | internet |
| --- | --- | --- | --- | --- | --- |
| **browser** | ✔ | – | – | – | |
| **proxy** | | ✔ | – | – | – |
| **api** | – | | ✔ | ✔ | – |
| **worker** | – | – * | ✔ | ✔ | ✔ |
| **migrate** | – | – | ✔ | – | – |

\* In development the worker may also request `api:3000`, so the demo works without internet.

Every ✔ needs a shared network. Every "–" that matters needs the absence of one. Four networks cover it:

| Network | Members | `internal` | Purpose |
| --- | --- | --- | --- |
| `public` | proxy | no | Carries the published port |
| `app` | proxy, api | **yes** | Requests from the proxy |
| `data` | api, worker, migrate, db, cache | **yes** | Database and cache traffic |
| `egress` | worker | no | The only way out to the internet |

An `internal: true` network has no route to the outside. That gives the design its best property: the API parses
input from strangers, and if someone finds a way to run code in it, that code cannot download a toolkit or send your data
to another server. The worker does have internet access, but nobody can send it a request.

The proxy needs `public` for a practical reason: a container that is only on internal networks cannot publish a port.

One gap remains visible in the table. The worker and the API share `data`, so the worker *can* open a connection to the
API even in production. A network groups containers, it does not filter ports or directions. Closing that gap would take a
separate network per pair, and here it is not worth it. Write such things down instead of discovering them during an
incident.

## Volumes: what must survive?

Go through every service and ask what happens if its filesystem vanishes right now.

| Service | Lost with the container | Decision |
| --- | --- | --- |
| db | every monitor and result | **named volume** `db-data`, plus backups |
| cache | a list that is rebuilt in milliseconds | no volume. Persistence off, `tmpfs` for `/data` |
| api, worker, proxy | temporary files | nothing. Read-only root and a small `tmpfs` on `/tmp` |

A volume protects data from `docker compose down`. It does not protect it from `down -v`, a broken disk, or a bad
`DELETE`. Those need a dump on another machine, which is part of [M7](/modules/13-capstone/02-build#m7-deploy-back-up-roll-back).

## Secrets

There are two: the database password and the admin token that protects adding and removing URLs. Both arrive as files:

```yaml
environment:
  DB_PASSWORD_FILE: /run/secrets/db_password
secrets: [db_password]
```

With a plain environment variable the value shows up in `docker inspect`, in crash reports that dump the environment, and
in every child process. A file is read once by the process that needs it. The official `postgres` image supports the
`_FILE` suffix, and the application code follows the same convention.

Be honest about the limits. Compose mounts the file from the host as it is: it is not encrypted, and whoever can read
that folder or use the Docker socket has the secret. For one server, a folder with strict permissions is reasonable.

The repository contains `secrets/dev/db_password.txt` with the value `dev-only-not-a-secret`. That is deliberate. A new
developer runs one command and it works, and production refuses to start without its own files.

## The dangerous feature

Dockyard sends requests to addresses that users type in. The requests come from *inside* your network. An attacker
would enter `http://db:5432`, `http://192.168.1.1` (your router), or `http://169.254.169.254`, the address where many
cloud providers serve credentials to the machine. This is **server-side request forgery**, SSRF. Here even "up" or
"down" is a leak: it turns the board into a port scanner.

Checking the text of the URL is not enough. `http://status.evil.example` looks harmless and can resolve to `10.0.0.5`.
Checking the DNS answer first and connecting later is not enough either, because the second lookup may return something
different (**DNS rebinding**). Dockyard therefore has several layers:

| Layer | Stops | Where |
| --- | --- | --- |
| Only the admin token may add URLs | Strangers | api |
| `http`/`https`, ports 80 and 443, no credentials, no private IP literals, no names without a dot | The obvious cases, with a clear error | api, `parseTarget` |
| The address is checked **during** the connection's own DNS lookup | Names that resolve to private addresses, and rebinding | worker, `guardedLookup` |
| Redirects are not followed | A public site that answers "go to 169.254.169.254" | worker |
| The body is never read or shown | Using the board to read internal pages | worker |

The central function replaces the lookup that Node performs for the connection. The address that was checked is the
address that is used:

```js
export function guardedLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err)
    const bad = addresses.find((a) => !isPublicAddress(a.address))
    if (bad || addresses.length === 0) return callback(new TargetError('host resolves to a private address'))
    if (options.all) callback(null, addresses)
    else callback(null, addresses[0].address, addresses[0].family)
  })
}
```

The API cannot do the DNS part at all: it sits on internal networks and cannot resolve public names. That is a
nice example of the network design pushing a check to the place where it belongs.

What about monitoring something internal on purpose? `ALLOWED_PRIVATE_TARGETS` takes exact `host:port` pairs. It is
`api:3000` in development and empty in production. A switch like `DEMO=true` that turns the whole guard off would be
simpler, and sooner or later somebody would leave it on.

What is **not** covered: your own server's public IP address is a public address. If another service listens on ports 80
or 443 there, Dockyard can be pointed at it. A firewall on the host is the right tool for that.

## Write the decisions down

A decision record is a few lines: context, decision, what you give up. These four are enough for Dockyard. Write your own
if you disagree.

**1. Compose on one host, not Kubernetes.** A status board for a small team does not need several nodes. *We give up*
automatic failover: if the server is down, so is the board. Run a second, external check on the board itself.

**2. PostgreSQL holds the schedule, Redis only wakes the worker.** `next_check_at` is a column, and workers claim rows with
`FOR UPDATE SKIP LOCKED`. *We give up* a dedicated job queue with priorities and retries. *We gain* that Redis may lose
everything at any moment.

**3. Migrations run as a one-off container before the API starts.** Not on API start, because with several API
replicas they would compete, and a failing migration would look like a crash loop. *We give up* nothing on one host, but
migrations must stay compatible with the previous version, or a rollback breaks.

**4. Our images use a commit SHA as tag, third-party images a major version tag.** Our tag never moves, so "what is
running?" has one answer. `postgres:17-alpine` moves and brings security fixes on the next pull. *We give up* exact
reproducibility for PostgreSQL and Redis. If you need it, pin digests in `.env.prod` and let a bot such as Renovate
update them. A digest nobody updates is a frozen set of vulnerabilities.

## ▶ Walkthrough

<SequencePlayer
  title="An SSRF attempt meets the design"
  :actors="[
    { id: 'attacker', label: 'Attacker', icon: '🕵️' },
    { id: 'api', label: 'api', icon: '🖥️' },
    { id: 'db', label: 'db', icon: '🐘' },
    { id: 'worker', label: 'worker', icon: '⚙️' },
    { id: 'dns', label: 'DNS', icon: '📖' },
  ]"
  :steps="[
    { from: 'attacker', to: 'api', label: 'POST url=http://db:5432', say: 'Assume the attacker has stolen the admin token. First they try the obvious target, our own database.' },
    { from: 'api', to: 'attacker', label: '422 only ports 80 and 443', kind: 'error', say: 'The api refuses. Wrong port, and a host name without a dot. This check is cheap and gives a clear message.' },
    { from: 'attacker', to: 'api', label: 'POST url=http://x.evil.example', say: 'The second attempt looks like any public site. The api cannot know better, because it has no access to public DNS.' },
    { from: 'api', to: 'db', label: 'INSERT INTO monitors', say: 'The row is stored. Nothing dangerous has happened yet, because the api itself never opens the URL.' },
    { from: 'worker', to: 'db', label: 'claim due monitors', say: 'The worker picks up the row.' },
    { from: 'worker', to: 'dns', label: 'A x.evil.example?', say: 'Node starts to connect and calls our lookup function instead of its own.' },
    { from: 'dns', to: 'worker', label: '169.254.169.254', kind: 'res', say: 'The attacker controls this DNS zone and answers with the cloud metadata address.' },
    { label: 'Not public: connection refused by us', over: ['worker'], kind: 'note', say: 'The address is in a blocked range, so the lookup fails and no packet is sent to it. There is no second lookup that could return something else.' },
    { from: 'worker', to: 'db', label: 'down, blocked: private address', say: 'The result is stored like any other failed check. The attacker learns only that the guard works.' },
  ]"
/>

## Common pitfalls

::: warning One network for everything
Compose creates a default network and it just works, so nobody thinks about it. The cost: a hole in the proxy is one hop from
the database. Write the matrix, then name the networks.
:::

::: warning `internal: true` on the network with the published port
The port mapping does not work and the browser cannot connect. The proxy needs one normal network.
:::

::: warning Treating Redis as storage because it is there
If the only copy of a job is in a Redis list with `allkeys-lru`, memory pressure deletes it silently. Decide per key:
can I rebuild this?
:::

::: warning Filtering URLs with string checks
`http://2130706433/` is `127.0.0.1`, and so is `http://0x7f.1/`. Parse with a real URL parser, then judge the IP address
that will actually be used.
:::

## Quiz

<Quiz :questions="[
  { q: 'Why do api, worker and migrate share one image?', options: ['Compose allows only one custom image', 'They share code and dependencies, and one tag then describes the whole application', 'Containers with the same image share memory', 'It is required for a shared network'], answer: 1, explain: 'Different commands on one image keep the versions in step. Two images could drift apart.' },
  { q: 'The api is attached only to networks with <code>internal: true</code>. What is the effect?', options: ['It cannot be reached by the proxy', 'It cannot use DNS names of other containers', 'It cannot open connections to the internet', 'It starts after all other services'], answer: 2, explain: 'Internal networks have no route out. Containers on the same internal network still find and reach each other by name.' },
  { q: 'Why is the target address checked during the connection and not once when the URL is added?', options: ['The DNS answer can change between the check and the connection', 'DNS is too slow for an API request', 'Node cannot resolve names in an API process', 'PostgreSQL would reject the row'], answer: 0, explain: 'That is DNS rebinding. Checking the exact address that is used for the connection removes the gap.' },
  { q: 'Redis loses all its data. What does Dockyard lose?', options: ['All check results', 'The list of monitored URLs', 'The admin token', 'A cached list and perhaps a wake-up signal, both replaceable'], answer: 3, explain: 'The schedule and the results are in PostgreSQL. The worker finds due monitors on its next round even without the signal.' },
  { q: 'What does a named volume not protect you from?', options: ['Recreating the container', 'A wrong DELETE statement', 'Updating the image to a new patch version', 'Running docker compose down'], answer: 1, explain: 'The volume keeps whatever state the database has, including mistakes. Only a backup lets you go back.' },
]" />

## Key takeaways

- Decide processes, reachability, data and secrets **before** writing YAML.
- One application version, **one image**, several commands.
- Draw a **reachability matrix** and derive networks from it. `internal: true` removes the route to the internet.
- For every service, ask what its lost filesystem would cost. The answer is a volume, a `tmpfs`, or nothing.
- Requests to user-supplied URLs need several layers, and the decisive one checks the **address actually used**.
- Record what you give up with each decision. That is the part you will have forgotten in six months.
