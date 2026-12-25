# Ports, localhost & publishing

> After this lesson you can tell which machine `localhost` means in any command, make a container
> reachable from exactly where it should be, and nowhere else.

## Why it matters

Your API runs on your laptop and talks to Postgres at `localhost:5432`. You put the API in a
container, change nothing else, and get this:

```text
Error: connect ECONNREFUSED 127.0.0.1:5432
```

Postgres is running. You can reach it from your database tool. The connection string has not changed.
You restart things, disable the firewall, and search the error message. Yet the message is precise:
the API asked *its own* localhost, and nothing is listening there.

Nearly every connection problem in Docker comes down to one question: **whose localhost?**

## Every container has its own network

When Docker starts a container, the Linux kernel gives it its own **network namespace**: a private
set of network interfaces, IP addresses, ports and firewall rules. Inside it are two interfaces that
matter:

- `lo`, the loopback interface with the address `127.0.0.1`, also called `localhost`.
- `eth0`, a virtual network card connected to a Docker network, with an address such as `172.17.0.2`.

```bash
docker run --rm alpine:3.22 ip address
```

Both interfaces appear in the output. Three consequences:

1. **`localhost` in a container is that container.** Not your laptop, not another container.
2. **Ports do not collide.** Ten containers can all listen on port 3000, each in its own namespace.
3. **Nothing is reachable from outside** until you say so.

| Command or setting | Where it runs | What `localhost` means |
| --- | --- | --- |
| Address bar of your browser | Your machine | Your machine |
| `curl localhost:8080` in your terminal | Your machine | Your machine |
| `docker exec api wget -qO- localhost:3000` | Container `api` | Container `api` |
| `DATABASE_URL=...@localhost:5432` passed to `api` | Read by code in `api` | Container `api` |
| `fetch('http://localhost:3000')` in JavaScript on a web page | The visitor's browser | The visitor's machine |

The last row catches many people. Code on a web page runs in the browser, not in the container that
served it.

::: tip 🌉 Bridge
Treat every container as a separate computer that happens to be very small and very close. You would
not expect `localhost` on your laptop to reach a colleague's laptop. You would use its name or
address. Between containers it is the same, and the [next lesson](/modules/04-networking/02-networks-and-dns)
gives them names.
:::

## Publishing a port

To let traffic from your machine into a container, **publish** a port when you create it:

```bash
docker run -d --name web -p 8080:80 nginx:alpine
curl.exe http://localhost:8080
```

(On macOS and Linux it is just `curl`.) Read `-p 8080:80` as `host:container`, outside to inside.
Docker listens on port 8080 of the host and forwards to port 80 of the container.

| Form | Meaning |
| --- | --- |
| `-p 8080:80` | Host port 8080 on **all interfaces** |
| `-p 127.0.0.1:8080:80` | Host port 8080 on the **loopback interface only** |
| `-p 127.0.0.1::80` | A free host port chosen by Docker, loopback only |
| `-p 5353:53/udp` | UDP instead of TCP |
| `-P` | Every port the image declares with `EXPOSE`, on random host ports |

```bash
docker port web
```

```text
80/tcp -> 0.0.0.0:8080
80/tcp -> [::]:8080
```

Two clarifications save a lot of time. `EXPOSE` in a Dockerfile publishes nothing; it documents which
port the software uses. And ports are fixed when the container is created, so adding one means
replacing the container.

## The other trap: listening on 127.0.0.1 inside

You publish the port correctly and still get an empty reply or a reset connection:

```text
curl: (52) Empty reply from server
```

A server chooses which interface it listens on. Many development servers pick `127.0.0.1` on purpose,
so that other people on the network cannot connect. In a container that means: *only processes in this
container may connect*. Published traffic arrives through `eth0`, where nobody is listening.

The server must listen on `0.0.0.0`, which means "all interfaces":

| Tool | Setting |
| --- | --- |
| Vite | `vite --host 0.0.0.0` |
| Flask | `flask run --host 0.0.0.0` |
| Django | `python manage.py runserver 0.0.0.0:8000` |
| Uvicorn | `uvicorn app:app --host 0.0.0.0` |
| Node `http` | `server.listen(3000)` already uses all interfaces |

The startup log usually tells you. `Running on http://127.0.0.1:5000` inside a container is a bug
report. You can also ask the container directly:

```bash
docker exec web netstat -tln
```

```text
Proto Recv-Q Send-Q Local Address           Foreign Address         State
tcp        0      0 0.0.0.0:80              0.0.0.0:*               LISTEN
```

If the local address were `127.0.0.1:80`, publishing would not help.

So `127.0.0.1` can appear in two places with opposite effects: *inside* the container it blocks you,
and in front of the *host* port it protects you.

## Publish on loopback by default

`-p 5432:5432` opens port 5432 on every interface of the host. On a laptop in a café, that includes
the café's network. On a cloud server it includes the internet. For anything only you need, add the
address:

```bash
docker run -d --name db -e POSTGRES_PASSWORD=demo-only -p 127.0.0.1:5432:5432 postgres:17-alpine
```

Even better, ask whether you need to publish at all. If only another container uses the database,
the answer is no: containers on the same network reach each other without published ports.

::: warning Published ports bypass ufw
On a Linux server you may have set up `ufw` to allow only ports 22 and 443. Docker writes its own
packet-filter rules, and traffic to published ports is redirected before it reaches the rules ufw
manages. `ufw status` says 5432 is blocked, and the world can connect anyway. Docker documents the two
tools as incompatible. Use loopback publishing, a reverse proxy
([lesson 3](/modules/04-networking/03-reverse-proxy)), or a firewall outside the machine, such as your
cloud provider's security groups.
:::

One more detail for servers: before Docker Engine 28, other machines on the same local network
segment could, with some effort, reach ports published on `127.0.0.1`. Keep the engine up to date.

## From a container to the host

Sometimes the arrow points the other way: the API is in a container, and the database runs directly on
your machine. `localhost` is wrong, as you now know. Use the special name `host.docker.internal`:

```bash
docker run --rm alpine:3.22 wget -qO- http://host.docker.internal:3000
```

- On **Docker Desktop** (Windows, macOS) the name works out of the box.
- On **Docker Engine for Linux** you have to add it. `host-gateway` stands for the host's address as
  seen from the container:

```bash
docker run --rm --add-host host.docker.internal:host-gateway alpine:3.22 wget -qO- http://host.docker.internal:3000
```

Adding the flag everywhere is harmless, so teams with mixed machines simply always include it. On
Linux there is another condition: the service on the host must listen on an interface the container can
reach, not only on `127.0.0.1`. The same rule again, seen from the other side.

## A checklist for "connection refused"

"Refused" and "timed out" are different clues. *Refused* means the address exists, but nothing listens
on that port. *Timed out* means that packets get no answer at all, typically because of a firewall or
separate networks.

1. **Who is connecting?** The browser, your terminal or a container? That decides what `localhost` is.
2. **Is the server running?** `docker ps` and `docker logs`.
3. **On which address and port does it listen?** The log or `netstat -tln` inside the container. You want
   `0.0.0.0` and the port you expect.
4. **Is the port published**, and is the right side of `-p` the port from step 3? `docker port NAME`.
5. **Does it work from inside?** `docker exec NAME wget -qO- http://127.0.0.1:PORT`. If yes, the problem
   is in the publishing or the listening address. If no, it is in the application.

## ▶ Walkthrough

<SequencePlayer
  title="A published port, refused and then answered"
  :actors="[
    { id: 'curl', label: 'curl on host', icon: '⌨️' },
    { id: 'host', label: 'host:8080', icon: '🖥️' },
    { id: 'eth', label: 'eth0 :3000', icon: '🔌' },
    { id: 'app', label: 'server', icon: '⚙️' },
  ]"
  :steps="[
    { from: 'app', to: 'app', label: 'listen 127.0.0.1:3000', kind: 'self', say: 'A development server starts in the container. By default it listens on 127.0.0.1, the loopback interface of the container.' },
    { from: 'curl', to: 'host', label: 'GET localhost:8080', say: 'You published 8080 to 3000 and call localhost on your machine. Docker is listening there.' },
    { from: 'host', to: 'eth', label: 'forward to 172.17.0.2:3000', say: 'Docker forwards the connection to the network card of the container, eth0, on port 3000.' },
    { from: 'eth', to: 'host', label: 'connection refused', kind: 'error', say: 'Nobody listens on eth0. The server accepts connections on loopback only, so the kernel refuses this one.' },
    { from: 'host', to: 'curl', label: 'empty reply', kind: 'error', say: 'Curl reports an empty reply or a reset, although the port is published and the server is running.' },
    { from: 'app', to: 'app', label: 'listen 0.0.0.0:3000', kind: 'self', say: 'You restart the server with host 0.0.0.0. It now accepts connections on every interface, including eth0.' },
    { from: 'curl', to: 'host', label: 'GET localhost:8080', say: 'You try the same request again.' },
    { from: 'host', to: 'app', label: 'forwarded via eth0', say: 'This time the forwarded connection finds a listener.' },
    { from: 'app', to: 'curl', label: '200 OK', kind: 'res', say: 'The answer travels back the same way. The publish flag was right all along; the listening address was the problem.' },
  ]"
/>

## Common pitfalls

::: warning localhost in a connection string
Any setting that a container reads is interpreted *in that container*. Replace `localhost` with the
other container's name on a shared network, or with `host.docker.internal` for a service on your
machine.
:::

::: warning Swapping the two sides of -p
`-p 3000:8080` sends host port 3000 to container port 8080. If the application listens on 3000, you get
an empty reply or a reset. Left is the host, right is the container.
:::

::: warning Publishing a database to the world
`-p 5432:5432` on a server with a public address is an open database with a password that somebody will
guess. Leave the port unpublished, or bind it to `127.0.0.1` and use an SSH tunnel.
:::

::: warning port is already allocated
Another process or container has the host port. Find it with `docker ps`, or simply choose another left
side: `-p 8081:80`. The right side stays as it is.
:::

## Quiz

<Quiz :questions="[
  { q: 'An API in a container uses <code>localhost:5432</code>. Postgres runs in another container. What happens?', options: ['It works if both containers use the same image', 'It works once port 5432 is published on the host', 'The connection is refused', 'Docker redirects it to the Postgres container'], answer: 2, explain: 'localhost is the API container itself, where nothing listens on 5432. Publishing opens a port on the host and does not change that.' },
  { q: 'The log inside a container says <code>Running on http://127.0.0.1:5000</code> and <code>-p 5000:5000</code> gives an empty reply. What is the fix?', options: ['Make the server listen on 0.0.0.0', 'Add EXPOSE 5000 to the Dockerfile', 'Publish with -p 127.0.0.1:5000:5000', 'Use a different host port'], answer: 0, explain: 'Published traffic arrives on eth0, but the server accepts loopback connections only. It has to listen on all interfaces of the container.' },
  { q: 'You want to reach a development database from your own machine only. Which flag is best?', options: ['<code>-p 5432:5432</code>', '<code>-P</code>', '<code>--expose 5432</code>', '<code>-p 127.0.0.1:5432:5432</code>'], answer: 3, explain: 'Binding the host side to loopback keeps other machines out. Without an address, Docker publishes on all interfaces.' },
  { q: 'On a Linux server, ufw blocks port 8080, and a container runs with <code>-p 8080:80</code>. Can the internet reach it?', options: ['No, ufw always has the last word', 'Yes, Docker rules handle the traffic first', 'Only over IPv6', 'Only if EXPOSE is set in the image'], answer: 1, explain: 'Traffic to published ports is redirected before it reaches the chains ufw manages. Publish on loopback or filter outside the machine.' },
  { q: 'How does a container on Docker Engine for Linux reach a service on the host?', options: ['With localhost and the same port', 'With the name of the host machine only', 'With host.docker.internal and --add-host', 'It is not possible without host networking'], answer: 2, explain: 'Add <code>--add-host host.docker.internal:host-gateway</code>. Docker Desktop provides the name without the flag.' },
]" />

## Key takeaways

- Every container has its own network namespace: **`localhost` is the container itself**.
- **`-p host:container`** publishes on all interfaces. **`-p 127.0.0.1:host:container`** keeps it on your machine.
- Inside the container, servers must listen on **`0.0.0.0`** to be reachable.
- `EXPOSE` documents, `-p` publishes, and containers on a shared network need neither.
- Published ports **bypass ufw** on Linux.
- To reach the host, use **`host.docker.internal`**, plus `--add-host` on Docker Engine for Linux.
