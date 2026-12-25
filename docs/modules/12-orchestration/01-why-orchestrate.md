# Why orchestrators exist (and Swarm)

> After this lesson you can explain what an orchestrator does that Compose does not, describe the
> reconciliation loop behind every one of them, and run a small Swarm service to see it at work.

## Why it matters

Your app runs on one server with Compose, and it runs well. Then three things happen in the same quarter.
Traffic doubles, so you rent a second server and copy the Compose file to it. The first server dies on a
Saturday, and somebody has to notice, log in and move everything by hand. And the company asks for
deployments during the day, without the five seconds of "502 Bad Gateway".

Each problem can be solved with a script. A script that picks a server. A script that checks whether a
server is alive. A script that starts the new version, waits, and then stops the old one. After a year you
maintain a home-made, undocumented orchestrator. Knowing what the real ones do helps you to decide when to
stop writing scripts, and equally, when a single server is still perfectly fine.

## What one host cannot do

Compose is a tool for **one Docker host**. Within that limit it is excellent. The limit shows up here:

| Problem | On one host with Compose |
| --- | --- |
| The host fails | Everything is down until a person acts |
| Updating the OS or Docker | Downtime, or careful manual work |
| More load than one machine can carry | Buy a bigger machine |
| Update without a gap | Build it yourself with a proxy and two copies |
| A container is unhealthy but running | Nothing happens |
| Ten teams, a hundred services | Everybody shares one machine and one access level |

How much of that hurts depends on your situation. A host that fails once every few years and is rebuilt in
30 minutes from Git and backups is acceptable for a surprising number of businesses.

## The one idea: desired state

`docker run` is an **imperative** command: do this now. What happens afterwards is not its concern.

An orchestrator is **declarative**. You describe a result: "three copies of `api:1.4.2`, each with 256 MB,
reachable under the name `api`". The orchestrator stores this **desired state** and then runs a loop, forever:

```text
observe   → what is actually running?
compare   → how does it differ from the desired state?
act       → start, stop or move something to close the gap
(repeat)
```

This is called **reconciliation**. Almost every feature follows from it:

- A container crashes: two are running, three are desired, so one is started. That is **self-healing**.
- You change 3 to 6: three are missing, so three are started. That is **scaling**.
- You change `1.4.2` to `1.5.0`: the running ones no longer match, so they are replaced step by step. That is
  a **rolling update**.
- A server disappears: its containers are missing, so they are started elsewhere. That is **failover**.

Nobody wrote four features. There is one loop and four kinds of difference.

::: tip 🌉 Bridge
If you know React, you know this model. You do not modify the DOM step by step. You declare what it should
look like, and the library computes the difference and applies it. An orchestrator does the same with
containers on servers instead of nodes in a document.
:::

This also explains a typical beginner's experience: you stop a container by hand, and it comes back. You are
arguing with the loop. To change reality, change the desired state.

## What else an orchestrator does

**Scheduling.** With ten servers, somebody has to decide where a container runs. The **scheduler** filters the
nodes with enough free CPU and memory, takes rules into account ("not two replicas on the same node", "only
on machines with a GPU"), and picks one. That is why you must declare how much your containers need: without
numbers, the scheduler is guessing.

**Service discovery and load balancing.** Containers come and go, and their addresses change each time. The
orchestrator gives a group of replicas one stable name, and distributes connections over those that are
healthy. You know the simple form from Compose: `http://api:3000`.

**Networking across hosts.** A container on server A can reach one on server B as if they shared a network.
In Swarm, and in many Kubernetes setups, an overlay network tunnels the packets.

**Configuration and secrets.** Both are stored centrally and delivered to the containers that need them.

**What it does not do.** An orchestrator does not make your app scalable. If it keeps sessions in memory or
writes uploads to its local disk, three replicas will only produce three different truths. State belongs in a
database, a cache or object storage *before* you scale out. And it does not repair bugs. It restarts them.

### The control plane and quorum

The loop has to run somewhere. Clusters separate **control plane** nodes, which store the desired state and
make decisions, from **worker** nodes, which run your containers. The state lives in a replicated store that
needs a majority to agree. With 3 control plane nodes you can lose 1, with 5 you can lose 2. With 2 you can
lose none, which makes 2 worse than 1. That is why control planes have an odd number of nodes.

If the control plane is down, your containers **keep running**. Only the loop is missing: nothing gets
repaired, scaled or deployed until it returns.

## Swarm in one page

Docker Engine has an orchestrator built in: **Swarm mode**. It is the shortest way to see the ideas in
action, because you already have it.

```bash
docker swarm init                          # this engine becomes a manager
docker service create --name web --replicas 3 -p 8080:80 nginx:alpine
docker service ps web                      # three tasks and the node each one runs on
```

If the machine has several network addresses, `init` asks you for `--advertise-addr`. Now remove one of the
containers by force and look again a few seconds later:

```bash
docker rm -f $(docker ps -q --filter name=web.2)
docker service ps web
```

The history shows the failed task and its replacement. You did not restart anything; the loop did.

Scaling and updating are changes of the desired state:

```bash
docker service scale web=5
docker service update --image nginx:1.29-alpine --update-parallelism 1 --update-delay 10s web
docker service rollback web
```

For whole applications there are **stacks**, described in a Compose file:

```yaml
services:
  web:
    image: ghcr.io/acme/web:1.4.2
    ports: ['8080:80']
    deploy:
      replicas: 3
      update_config:
        order: start-first       # start the new task before the old one stops
        failure_action: rollback
      resources:
        limits: { memory: 256M }
```

```bash
docker stack deploy -c compose.yaml shop
```

Differences from `docker compose up` to keep in mind: `build:` is ignored, so images must be in a registry
that every node can reach. `depends_on` has no effect on the order. The file is read with an older schema than
the one Compose uses, so newer keys are rejected.

When you are finished, `docker service rm web` and `docker swarm leave --force` return the engine to normal.

### Where Swarm stands today

You may read that "Swarm is dead". That mixes up two products. The original standalone *Swarm* from
2014 is long gone. **Swarm mode** is part of Docker Engine, continues to receive fixes in current releases,
and Mirantis has announced commercial support until at least 2030.

At the same time, it is a small ecosystem. New features are rare, cloud providers offer no managed Swarm, and
tools, tutorials and job postings concentrate on Kubernetes. Swarm is reasonable for a handful of servers that
one team runs itself, when Compose is almost enough. For a long-term platform decision, compare it with the
options in [lesson 4](/modules/12-orchestration/04-choosing-a-platform).

| | Compose | Swarm | Kubernetes |
| --- | --- | --- | --- |
| Hosts | One | Several | Several to thousands |
| Continuous reconciliation | No (restart policy only) | Yes | Yes |
| Rolling updates, rollback | No | Yes | Yes |
| Autoscaling | No | No | Yes |
| Offered as a managed service | – | Practically no | By every large cloud |
| Time to learn | Hours | Days | Weeks to months |

## ▶ Walkthrough

<SequencePlayer
  title="A server dies on a Saturday"
  :actors="[
    { id: 'you', label: 'You', icon: '🧑‍💻' },
    { id: 'cp', label: 'Control plane', icon: '🧠' },
    { id: 'a', label: 'Node A', icon: '🖥️' },
    { id: 'b', label: 'Node B', icon: '🖥️' },
  ]"
  :steps="[
    { from: 'you', to: 'cp', label: 'desired: 3 x api:1.4.2', say: 'You declare the result you want. The control plane stores it. This is the only thing you do in the whole story.' },
    { from: 'cp', to: 'cp', label: 'observe: 0 running, 3 missing', kind: 'self', say: 'The loop compares desired and actual state. Three replicas are missing.' },
    { from: 'cp', to: 'a', label: 'run 2 replicas', say: 'The scheduler looks for nodes with enough free resources and places two replicas on node A.' },
    { from: 'cp', to: 'b', label: 'run 1 replica', say: 'The third replica goes to node B, so that not everything depends on one machine.' },
    { from: 'a', to: 'cp', label: 'heartbeats stop', kind: 'error', say: 'Saturday night. Node A loses power. Its regular heartbeats no longer arrive.' },
    { from: 'cp', to: 'cp', label: 'observe: 1 running, 2 missing', kind: 'self', say: 'After a timeout the control plane considers the node lost. The comparison now shows a gap of two.' },
    { from: 'cp', to: 'b', label: 'run 2 more replicas', say: 'The same logic as at the beginning closes the gap. There is no special code path for disasters.' },
    { from: 'b', to: 'cp', label: '3 running', kind: 'res', say: 'All three replicas run on node B, provided that it has enough free capacity. Spare capacity is part of the price of failover.' },
    { label: 'You read about it on Monday', over: ['you', 'cp'], say: 'The service was reduced for a short time and then recovered. You still need to replace the node, but not at three in the morning.' },
  ]"
/>

## Common pitfalls

::: warning Adding an orchestrator to an app that keeps state locally
Sessions in memory and uploads on the local disk break as soon as a second replica exists. Move state out
of the containers first. You need that for any kind of scaling, with or without an orchestrator.
:::

::: warning A cluster of two nodes for high availability
Two control plane nodes cannot form a majority when one fails. And if both workers are 80% busy, the
survivor cannot take over. Plan for the loss of one node, both in votes and in capacity.
:::

::: warning Fixing things by hand on the node
Manual changes are overwritten by the loop, or worse, survive and are known to nobody. Change the
declaration, ideally in Git.
:::

::: warning Believing that an orchestrator replaces backups
Replication protects against a failing machine, not against `DROP TABLE`. The database still needs backups
that leave the cluster.
:::

## Quiz

<Quiz :questions="[
  { q: 'What is the essential difference between <code>docker run</code> and an orchestrator?', options: ['The orchestrator uses a different image format', 'The orchestrator continuously compares desired and actual state and acts on the difference', 'Only an orchestrator can publish ports', 'The orchestrator needs no Linux kernel'], answer: 1, explain: 'docker run performs an action once. An orchestrator stores a declaration and keeps reconciling reality with it.' },
  { q: 'You kill a container that belongs to a Swarm service, and seconds later a new one is there. How do you get rid of it for good?', options: ['Kill it faster', 'Delete the image on the node', 'Change the desired state: scale down or remove the service', 'Restart the Docker daemon'], answer: 2, explain: 'The replacement is the loop doing its job. Change what you declared, not what is running.' },
  { q: 'How many control plane nodes do you need so that one may fail?', options: ['1', '2', '4 at least', '3'], answer: 3, explain: 'A majority must survive. With 3 nodes, 2 remain and 2 of 3 is a majority. With 2 nodes, the remaining one is only half.' },
  { q: 'The control plane of a cluster is down for ten minutes. What happens to the running containers?', options: ['They keep running, but nothing is repaired or deployed', 'They are stopped to be safe', 'They are moved to other nodes', 'They restart every minute'], answer: 0, explain: 'The nodes continue to run what they were told. Only decisions are missing: no healing, no scaling, no rollouts.' },
  { q: 'Which app is ready to run with three replicas?', options: ['One that keeps the shopping cart in process memory', 'One that writes uploads to its own container filesystem', 'One that stores sessions in Redis and uploads in object storage', 'One that runs a nightly job inside every process'], answer: 2, explain: 'Replicas must be interchangeable. As soon as a replica holds something the others do not have, users see different results. The nightly job would run three times.' },
]" />

## Key takeaways

- Compose manages **one host**. Failover, spreading load and gap-free updates start beyond that.
- Orchestrators store a **desired state** and reconcile it with reality in an endless loop.
- Self-healing, scaling, updates and failover are the same loop reacting to different gaps.
- The scheduler needs resource numbers from you, and failover needs spare capacity.
- Swarm mode is built in, maintained and simple, with a small ecosystem.
- Orchestration requires **stateless replicas**. It fixes neither bugs nor missing backups.
