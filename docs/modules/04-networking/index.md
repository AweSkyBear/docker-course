# Module 04 · Networking

> Containers are easy to start and, at first, surprisingly hard to connect. Learn the few rules that
> decide who can reach whom, and "connection refused" becomes a question you can answer.

## What you'll learn

- What `localhost` means inside a container, and why it is behind most connection problems.
- How **published ports** work, which interface they open, and why a firewall on a Linux server may
  not stop them.
- How containers find each other **by name** on a user-defined network, and how to keep apart the ones
  that have no business talking.
- How a **reverse proxy** gives several containers one address, and how to read its `502 Bad Gateway`.
- A small, repeatable way to debug a connection from inside the network.

## Why it matters

Real applications are several processes: a web server, an API, a database, a cache. As soon as each
one lives in its own container, every connection between them crosses a network. `ECONNREFUSED
127.0.0.1:5432` is probably the most common error message in the life of a Docker beginner, and it has
nothing to do with the database.

It works in the other direction as well. A database port published "just for debugging" on a server is
open to the internet, and automated scanners find it quickly. The rules in this module are the same
ones that Compose ([module 05](/modules/05-compose/)) applies for you later, so learning them by hand
once pays off for good.

## Lessons

| # | Lesson | In one line |
| --- | --- | --- |
| 1 | [Ports, localhost & publishing](/modules/04-networking/01-ports-and-localhost) | Whose localhost is it, and which doors are open to whom |
| 2 | [User-defined networks & DNS](/modules/04-networking/02-networks-and-dns) | Containers that find each other by name, and networks that keep them apart |
| 3 | [One front door: a reverse proxy](/modules/04-networking/03-reverse-proxy) | Route by path, publish one port, and understand 502 |
| 🧪 | [Lab: wire up three containers](/modules/04-networking/lab) | Proxy, web and API on two networks, with a store the proxy cannot see |

## Prerequisites

- [Module 01](/modules/01-first-containers/): `docker run`, `logs`, `exec`.
- [Module 02](/modules/02-building-images/): building a small image from a Dockerfile.
- You know that a server listens on a port and that `http://localhost:8080` names a machine and a port.

## The lab

You will connect a proxy, a web page and an API by hand, with a small data store behind them. Only the
proxy gets a port on your machine, and you will prove that it cannot reach the store even if it knows
the address. Then you will repair two setups that both answer `502 Bad Gateway`, for two different
reasons. [Start the lab →](/modules/04-networking/lab)
