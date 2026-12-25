# User-defined networks & DNS

> After this lesson you can let containers find each other by name, keep the ones apart that should not
> talk, and debug a connection from inside the network.

## Why it matters

You know now that `localhost` will not reach another container. So you look up the database's address,
find `172.17.0.3`, put it in the configuration, and everything works. The next morning you restart
your machine, the containers come up in a different order, and `172.17.0.3` is the cache.

Addresses belong to whoever starts first. Names stay the same. Docker includes a small DNS server that
turns container names into addresses, but only on networks that you create yourself. That exception is
why the advice "just use the container name" works for half the people who try it.

## The default bridge, and why to avoid it

A Docker **bridge** network is a virtual switch inside the host. Containers plugged into the same
switch can exchange packets. If you do not mention a network, Docker plugs the container into a
built-in one, confusingly also named `bridge`:

```bash
docker network ls
```

```text
NETWORK ID     NAME      DRIVER    SCOPE
8f1c2a9d4b7e   bridge    bridge    local
c05d7e61f2aa   host      host      local
1b9e44d07c33   none      null      local
```

The default bridge exists for compatibility with the early days of Docker. Containers on it can reach
each other **by IP address only**:

```bash
docker run -d --name db-old redis:7-alpine
docker run --rm redis:7-alpine redis-cli -h db-old ping
```

The second command fails because the name `db-old` cannot be resolved. Now the same thing on a network
you create, a **user-defined** bridge:

```bash
docker network create shop
docker run -d --name db --network shop redis:7-alpine
docker run --rm --network shop redis:7-alpine redis-cli -h db ping
```

```text
PONG
```

| | Default `bridge` | User-defined bridge |
| --- | --- | --- |
| Reach containers by name | No | **Yes** |
| Who is on it | Every container started without `--network` | Only the ones you put there |
| Connect and disconnect while running | No, recreate the container | Yes |

The second row is a security point: on the default bridge, unrelated projects share a network. Make it
a habit to create one network per project. Compose does so automatically.

## How names are resolved

Look at the DNS configuration of a container on your own network:

```bash
docker run --rm --network shop alpine:3.22 cat /etc/resolv.conf
```

You will find the line `nameserver 127.0.0.11`. That is Docker's **embedded DNS server**, available
inside every container on a user-defined network. When a process looks up `db`:

- If a container with that name or alias shares a network with the asker, the server returns its
  current address.
- Otherwise it passes the question on to the DNS servers of the host. That is how `example.com` works.

The important words are "shares a network with the asker". DNS does not merely fail to *mention*
containers on other networks: names, like connections, exist per network.

### Aliases

A container is known by its name, and by any **aliases** you give it on a network:

```bash
docker run -d --name shop-db-2026 --network shop --network-alias database redis:7-alpine
```

Now `database` works, whatever the container itself is called. Configuration can say `database`, while
you replace the container behind it. If several containers share an alias, the DNS server returns all
their addresses, which spreads connections in a very simple way.

::: tip 🌉 Bridge
It works like import paths in code. You write `import { db } from './database'`, not the memory address
of the module, and somebody can replace the file without your noticing. The container name or alias is
the stable interface, and the IP address is an implementation detail you should never write down.
:::

### Which port?

Between containers you use the port the server **listens on**, never the published one. If Postgres
runs with `-p 5433:5432`, then:

- your machine connects to `localhost:5433`,
- another container connects to `db:5432`.

Containers on the same network reach *every* port of each other. Publishing has no influence on that.

## Several networks: who may talk to whom

A container can be on more than one network. This is the simplest and most effective security tool in
this module, because containers without a common network cannot reach each other.

```text
        frontend                     backend (internal)
┌───────────────────────┐     ┌───────────────────────┐
│  proxy      web       │     │                 store │
│               api ────┼─────┼──── api               │
└───────────────────────┘     └───────────────────────┘
```

```bash
docker network create frontend
docker network create --internal backend
docker run -d --name store --network backend redis:7-alpine
docker run -d --name api --network frontend my-api
docker network connect backend api
```

`docker network connect` plugs a second network card into the running container. (`disconnect` pulls it
out again.) The API can now talk to both sides. The proxy, which is exposed to the internet, has no
path to the store. If somebody breaks into the proxy, the database is not the next step but the one
after that.

`--internal` additionally removes the route to the outside world. The store can neither download
anything nor send your data anywhere. Two consequences to know in advance: software on such a network
cannot fetch updates or call external APIs, and publishing a port on a container that is attached
*only* to internal networks has no effect.

::: warning The API is not a router
Being on both networks lets the *API process* talk to both sides. It does not forward packets between
them. The proxy cannot "go through" the API container to the store.
:::

## Other network drivers

| Driver | What it does | When to use it |
| --- | --- | --- |
| `bridge` | A virtual switch on one host | Nearly always |
| `host` | No network isolation: the container shares the host's interfaces and ports, and `-p` is ignored | Linux tools that need many ports or full network speed |
| `none` | Only a loopback interface | Jobs that must not have any network, such as processing untrusted files |
| `macvlan` | The container gets its own address on your physical network, as if it were a separate machine | Home servers, old software that expects this. Needs a cooperative network and Linux |
| `overlay` | A network across several hosts | Swarm; see [module 12](/modules/12-orchestration/01-why-orchestrate) |

`none` is underrated. `docker run --rm --network none ...` is a cheap way to be sure that a tool does
not phone home.

`host` is overrated. It often "fixes" a connection problem by removing the isolation that made the
mistake visible, and then your ports collide. With Docker Desktop, `host` refers to the Linux virtual
machine unless you enable an extra setting.

## Debugging from the inside

When A cannot reach B, test from A's position and go from the bottom up. Every step has a different
cause when it fails:

```bash
docker exec api nslookup store
docker exec api nc -zv -w 3 store 6379
docker exec web wget -qO- http://api:3000/
```

| Step | Failure looks like | Meaning |
| --- | --- | --- |
| 1. Name (`nslookup`) | `NXDOMAIN`, `can't resolve`, `getaddrinfo ENOTFOUND` | Not on a common network, a typo, or the target has stopped |
| 2. Port (`nc -zv`) | `Connection refused` | Reached the container, but nothing listens on this port or interface |
| | Timeout | Packets are dropped: separate networks or a firewall |
| 3. Protocol (`wget`) | An HTTP error status | The network is fine. Read the application's logs |

Then check who is plugged in where:

```bash
docker network inspect shop
docker inspect -f "{{json .NetworkSettings.Networks}}" api
```

Alpine-based images contain these small tools. Slim images often do not, and you should not install
debugging tools into a production image. Instead, borrow its network from a second container:

```bash
docker run --rm -it --network container:api alpine:3.22 sh
```

`--network container:NAME` starts the new container **inside the network namespace of the other one**.
It has the same address, the same DNS configuration and even the same `localhost`. Whatever you see in
this shell is what the API sees. Leave it, and the tools are gone. The image `nicolaka/netshoot` is
popular for this because it includes `curl`, `dig`, `tcpdump` and many more. It is several hundred
megabytes in size, so begin with Alpine.

## ▶ Walkthrough

<SequencePlayer
  title="A lookup that works, and one that must not"
  :actors="[
    { id: 'proxy', label: 'proxy', icon: '🚪' },
    { id: 'api', label: 'api', icon: '⚙️' },
    { id: 'dns', label: '127.0.0.11', icon: '📇' },
    { id: 'store', label: 'store', icon: '💾' },
  ]"
  :steps="[
    { label: 'two networks, api is on both', over: ['proxy', 'store'], say: 'There are two networks. The proxy and the API share frontend. The API and the store share backend.' },
    { from: 'api', to: 'dns', label: 'where is store?', say: 'The API wants to connect to the store and asks the embedded DNS server at 127.0.0.11.' },
    { from: 'dns', to: 'api', label: '172.19.0.2', kind: 'res', say: 'The API and the store are both on backend, so the server answers with the current address.' },
    { from: 'api', to: 'store', label: 'connect :6379', say: 'The API connects to the port on which the store listens. No published port is involved.' },
    { from: 'store', to: 'api', label: 'PONG', kind: 'res', say: 'The store answers.' },
    { from: 'proxy', to: 'dns', label: 'where is store?', say: 'Now the proxy asks the same question.' },
    { from: 'dns', to: 'proxy', label: 'NXDOMAIN', kind: 'error', say: 'The proxy has no network in common with the store, so for the proxy this name does not exist.' },
    { from: 'proxy', to: 'store', label: 'connect 172.19.0.2: no route', kind: 'error', say: 'Even with the IP address the connection fails. Docker blocks traffic between separate bridge networks.' },
    { label: 'Only api can reach store', over: ['api', 'store'], say: 'The network layout itself enforces who may talk to whom, with no rule in any application.' },
  ]"
/>

## Common pitfalls

::: warning Names on the default bridge
`Could not resolve host` between two running containers usually means that at least one was started
without `--network`. Check with `docker network inspect`.
:::

::: warning Using the published port between containers
`db:5433` fails when 5433 is only the host side of `-p 5433:5432`. Between containers use the
container's own port, `db:5432`.
:::

::: warning Hard-coded IP addresses
Addresses are handed out again at every start. If you see `172.` in a configuration file, replace it
with a name.
:::

::: warning One big network for everything
If every container of every project shares a network, each of them can reach every database. Create one
network per project, and split it into front and back when something faces the internet.
:::

## Quiz

<Quiz :questions="[
  { q: 'Two containers were started without <code>--network</code>. Can one reach the other by container name?', options: ['Yes, names always work on the same host', 'No, the default bridge has no name resolution', 'Yes, but only after publishing a port', 'No, they cannot exchange packets at all'], answer: 1, explain: 'On the default bridge only IP addresses work. Name resolution is a feature of user-defined networks.' },
  { q: 'Postgres runs with <code>-p 5433:5432 --name db --network shop</code>. What does another container on <code>shop</code> use?', options: ['localhost:5433', 'db:5433', 'host.docker.internal:5432', 'db:5432'], answer: 3, explain: 'Between containers you use the name and the port the server listens on. The published port 5433 exists on the host only.' },
  { q: 'What is <code>127.0.0.11</code> in a container?', options: ['The DNS server built into Docker', 'The address of the host machine', 'The gateway of the bridge network', 'The address of the first container'], answer: 0, explain: 'Containers on user-defined networks use it to resolve names and aliases. Unknown names are passed on to the DNS servers of the host.' },
  { q: 'What does <code>--internal</code> change about a network?', options: ['Containers on it can no longer resolve names', 'Containers on it are encrypted from each other', 'It has no route to the outside world', 'Only one container may join it'], answer: 2, explain: 'Containers on an internal network still reach each other by name, but have no external access, and publishing ports has no effect.' },
  { q: 'A slim API image has no <code>wget</code> or <code>nslookup</code>. How do you test its connections?', options: ['Rebuild the image with all tools included', 'Start Alpine with <code>--network container:api</code>', 'Use <code>--network host</code> for the API', 'Publish all ports of the API with <code>-P</code>'], answer: 1, explain: 'The helper container shares the network namespace of the API, so it sees the same DNS, addresses and localhost.' },
]" />

## Key takeaways

- Create a **user-defined network** per project. Name resolution works there, and not on the default bridge.
- Containers address each other as **`name:container-port`**. Published ports are for the host.
- The embedded DNS server at **127.0.0.11** only knows containers that share a network with the asker.
- **Separate networks isolate.** Put databases on a backend network, `--internal` if they need no internet.
- Debug in order: **name, port, protocol**. Each failure points to a different cause.
- **`--network container:NAME`** gives you tools in another container's network without changing its image.
