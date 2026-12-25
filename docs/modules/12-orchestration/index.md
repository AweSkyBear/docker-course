# Module 12 · Orchestration & Kubernetes

> What changes when one host is not enough, how Kubernetes answers it, and how to tell whether you need
> any of it.

## What you'll learn

- Which problems begin when containers run on more than one machine, and the one idea behind every
  orchestrator: **you declare a state, and a control loop keeps making it true**.
- The core of Kubernetes, translated from what you already know: pods, Deployments, Services, namespaces and
  the manifests that describe them.
- How a new version replaces an old one without dropping requests, how probes steer that process, and how
  you undo a bad release in seconds.
- An honest comparison of platforms: one server with Compose, a PaaS, managed Kubernetes, Swarm and Nomad.

## Why it matters

Kubernetes is the most common destination for container images in larger companies, so sooner or later you
will read its manifests, debug its pods or have to discuss whether to adopt it. Two mistakes are equally
expensive: running a business-critical system on one server that nobody can replace, and running a cluster
that needs more care than the product it hosts.

You can only judge that if you know what an orchestrator really does. The good news is that you already
have most of the pieces. Images, health checks, signals, limits, networks and stdout logs work exactly as in
the previous modules. What is new is *who* starts the containers, and what happens when one is missing.

## Lessons

| # | Lesson | In one line |
| --- | --- | --- |
| 1 | [Why orchestrators exist (and Swarm)](/modules/12-orchestration/01-why-orchestrate) | Desired state, scheduling, self-healing, and Swarm in one page |
| 2 | [Kubernetes: pods, deployments & services](/modules/12-orchestration/02-kubernetes-core) | The core objects, a translation table from Compose, and the kubectl commands you need |
| 3 | [Probes, rollouts & configuration](/modules/12-orchestration/03-rollouts-and-probes) | Updates without downtime, probes, resources, ConfigMaps, Secrets and rollbacks |
| 4 | [Compose, PaaS or Kubernetes?](/modules/12-orchestration/04-choosing-a-platform) | A decision table, the hidden costs, and a migration path |
| 🧪 | [Lab: Kubernetes in a container](/modules/12-orchestration/lab) | A real cluster in one container: deploy, scale, break, update, undo |

## Prerequisites

- [Module 5 · Docker Compose](/modules/05-compose/): Kubernetes is explained by comparison with it.
- [PID 1, signals & health checks](/modules/06-production-dockerfiles/03-signals-and-health): rolling
  updates depend on both.
- [Module 11 · Operating Containers](/modules/11-operations/): limits, exit codes and the debugging method.

## The lab

You start a complete Kubernetes cluster as a single container (k3s), so there is nothing to install and
nothing left over afterwards. You deploy a small app with three replicas, delete a pod and watch the
replacement appear, move to version 2 while requests keep flowing, and then release a broken version 3 that
never becomes ready. Your users will not notice, and one command brings you back.
[Start the lab →](/modules/12-orchestration/lab)
