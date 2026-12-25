# Module 11 · Operating Containers

> Starting a container takes a second. This module is about the months after that: logs, limits,
> failures, upgrades and full disks, handled calmly.

## What you'll learn

- How a log line travels from your code to `docker logs`, why the default setup can fill a disk, and how
  to fix that with four lines of configuration.
- How to choose memory, CPU and process limits, what happens when each one is hit, and how to make Node
  or the JVM respect them.
- A **debugging method** with a fixed order of questions, so that you never again stare at
  `Exited (137)` and guess.
- What keeps a single Docker host healthy: restart policies, safe image upgrades with a way back, disk
  hygiene, backups and a hardening checklist.

## Why it matters

Most container incidents are boring. A log file grew for eight months. A process was killed for using
memory nobody had budgeted. A service listened on the wrong interface. An image was updated without
anyone recording the previous version. None of these need deep kernel knowledge. They need someone who
knows where Docker writes things down and in what order to look.

The skills also transfer. Exit codes, cgroup limits, stdout logging and health checks mean the same
thing in Kubernetes, ECS or Cloud Run. What you practise here on one host is what you will need in
[module 12](/modules/12-orchestration/) on many.

## Lessons

| # | Lesson | In one line |
| --- | --- | --- |
| 1 | [Logs & logging drivers](/modules/11-operations/01-logging) | stdout as a contract, rotation, drivers, and what happens when the log pipe is full |
| 2 | [Resource limits & metrics](/modules/11-operations/02-limits-and-metrics) | Memory, CPU and PID limits, heap sizing, and which numbers deserve an alert |
| 3 | [Debugging containers systematically](/modules/11-operations/03-debugging) | State, exit code, logs, inspect, inside, network, host: always in that order |
| 4 | [Restart policies, upgrades & disk hygiene](/modules/11-operations/04-reliability-and-disk) | Survive crashes, reboots, updates and a filling disk |
| 🧪 | [Lab: seven broken containers](/modules/11-operations/lab) | Seven realistic faults to diagnose, with hints and solutions |

## Prerequisites

- [Module 5 · Docker Compose](/modules/05-compose/): the lab uses Compose for every case.
- [Module 6 · Production Dockerfiles](/modules/06-production-dockerfiles/), especially
  [PID 1, signals & health checks](/modules/06-production-dockerfiles/03-signals-and-health).
- Helpful: [cgroups](/modules/09-internals/02-cgroups) from module 9, for what limits are made of.

## The lab

You get seven small projects that somebody else broke. Each has a one-line complaint, such as "the log
says it is listening, but the browser gets nothing". You find the evidence, name the cause and fix it.
Hints are there if you need them, and a reference fix proves the diagnosis.
[Start the lab →](/modules/11-operations/lab)
