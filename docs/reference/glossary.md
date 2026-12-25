# Glossary

111 terms from A to Z in one or two lines. The link after each term leads to the lesson that covers it.

## A

**Alpine Linux**: A tiny Linux distribution based on musl and BusyBox, popular as a base image. → [Choosing a base image & shrinking it](/modules/06-production-dockerfiles/02-base-images)

**Anonymous volume**: A volume without a name, created by an image's `VOLUME` line or by `-v /path`. Easy to lose track of. → [The writable layer & named volumes](/modules/03-data/01-volumes)

**AppArmor**: A Linux security module that restricts what a program may touch. Docker applies a default profile where the host supports it. → [Least privilege at runtime](/modules/10-security/02-least-privilege)

**ARG**: A variable that exists only during the build. Visible in the image history, so not for secrets. → [CMD, ENTRYPOINT, ENV & ARG](/modules/02-building-images/03-cmd-entrypoint-env)

**Attestation**: Signed or attached metadata about an image, for example how it was built or what it contains. → [Scanning, SBOMs, provenance & signing](/modules/10-security/04-supply-chain)

## B

**Bake**: A buildx command that builds several targets from one definition file. → [Many images, one command: Bake](/modules/07-buildkit/04-bake)

**Base image**: The image named in `FROM`, on which yours is built. → [Choosing a base image & shrinking it](/modules/06-production-dockerfiles/02-base-images)

**Bind mount**: A folder or file of the host made visible in the container. Both sides see the same files. → [Bind mounts, tmpfs & permissions](/modules/03-data/02-bind-mounts)

**Bridge network**: A virtual switch on one host that connects containers. User-defined ones include DNS by name. → [User-defined networks & DNS](/modules/04-networking/02-networks-and-dns)

**Build cache**: Stored results of build steps. A step is reused if its instruction and inputs have not changed. → [Layers & the build cache](/modules/02-building-images/02-layers-and-cache)

**Build context**: The files that you hand to the builder, usually the current folder. `COPY` can read only from there. → [Your first Dockerfile](/modules/02-building-images/01-first-dockerfile)

**BuildKit**: Docker's build engine. It turns a Dockerfile into a graph and runs independent parts in parallel. → [How BuildKit builds: graphs & cache mounts](/modules/07-buildkit/01-buildkit)

**Buildx**: The CLI plugin for BuildKit: builders, several platforms, cache backends, Bake. → [Multi-platform images](/modules/07-buildkit/03-multi-platform)

## C

**Cache mount**: A folder that persists between builds but never becomes part of the image (`RUN --mount=type=cache`). → [How BuildKit builds: graphs & cache mounts](/modules/07-buildkit/01-buildkit)

**Capability**: One slice of root's power, such as binding low ports or changing file owners. Containers get a reduced set. → [Least privilege at runtime](/modules/10-security/02-least-privilege)

**cgroup**: Control group: the kernel feature that limits and measures CPU, memory and processes. → [cgroups: what a process can use](/modules/09-internals/02-cgroups)

**CMD**: The default command, or the default arguments for `ENTRYPOINT`. Easy to override. → [CMD, ENTRYPOINT, ENV & ARG](/modules/02-building-images/03-cmd-entrypoint-env)

**Compose**: The tool that describes several containers in one file and runs them as a project. → [From docker run to compose.yaml](/modules/05-compose/01-compose-basics)

**ConfigMap**: A Kubernetes object with non-secret configuration. → [Probes, rollouts & configuration](/modules/12-orchestration/03-rollouts-and-probes)

**Container**: An isolated process, or group of processes, started from an image with its own writable layer. → [What a container is (and is not)](/modules/01-first-containers/01-what-is-a-container)

**containerd**: The daemon below Docker that manages images and running containers. Kubernetes often uses it directly. → [containerd, runc & what dockerd does](/modules/09-internals/04-runtimes)

**Context (CLI)**: A named connection to a Docker engine, local or remote. → [Tags, promotion & deploying to a server](/modules/08-cicd/03-release-and-deploy)

**Copy-on-write**: A file from a lower layer is copied to the writable layer at the first change. Until then it is shared. → [OverlayFS & the OCI image format](/modules/09-internals/03-overlayfs-and-oci)

**CVE**: A public number for one known vulnerability. Scanners compare packages with the list. → [Scanning, SBOMs, provenance & signing](/modules/10-security/04-supply-chain)

## D

**Daemon**: A background service. In Docker's case `dockerd`, which does the work that the CLI asks for. → [containerd, runc & what dockerd does](/modules/09-internals/04-runtimes)

**Dangling image**: An image that lost its tag, usually because a newer build took it. → [Restart policies, upgrades & disk hygiene](/modules/11-operations/04-reliability-and-disk)

**Deployment**: The Kubernetes object that keeps a number of identical pods running and rolls out new versions. → [Kubernetes: pods, deployments & services](/modules/12-orchestration/02-kubernetes-core)

**Digest**: The SHA-256 checksum of a manifest. It names exactly one image content and never moves. → [Tagging & pushing images](/modules/02-building-images/04-tags-and-pushing)

**Distroless**: Base images that contain only a runtime and its libraries: no shell, no package manager. → [Choosing a base image & shrinking it](/modules/06-production-dockerfiles/02-base-images)

**Docker Desktop**: Docker for Windows, macOS and Linux with a managed Linux VM and a graphical interface. → [Set up your environment](/start/setup)

**Docker Hub**: The default public registry. Names without a registry refer to it. → [Images, containers & registries](/modules/01-first-containers/02-images-and-registries)

**Docker socket**: `/var/run/docker.sock`, the API of the daemon. Whoever can use it is effectively root on the host. → [The threat model & how escapes happen](/modules/10-security/01-threat-model)

**Dockerfile**: The text file with the instructions for building an image. → [Your first Dockerfile](/modules/02-building-images/01-first-dockerfile)

**.dockerignore**: List of files that never enter the build context. → [Your first Dockerfile](/modules/02-building-images/01-first-dockerfile)

## E

**ENTRYPOINT**: The fixed part of the start command. Arguments after the image name are appended to it. → [CMD, ENTRYPOINT, ENV & ARG](/modules/02-building-images/03-cmd-entrypoint-env)

**Environment variable**: A key and value handed to the process at start. The usual way to configure a container. → [CMD, ENTRYPOINT, ENV & ARG](/modules/02-building-images/03-cmd-entrypoint-env)

**Ephemeral**: Meant to be thrown away. Containers should be, their data usually should not. → [The writable layer & named volumes](/modules/03-data/01-volumes)

**Exec form**: A command as a JSON array, started directly without a shell. Signals reach the process. → [PID 1, signals & health checks](/modules/06-production-dockerfiles/03-signals-and-health)

**Exit code**: The number a process returns at the end. 0 is success, 137 means killed. → [Lifecycle, logs, exec & cleanup](/modules/01-first-containers/04-inspect-and-clean-up)

**EXPOSE**: A note in the image about the port it uses. It does not publish anything. → [Ports, localhost & publishing](/modules/04-networking/01-ports-and-localhost)

## G

**GHCR**: GitHub Container Registry, `ghcr.io`. → [Building images in GitHub Actions](/modules/08-cicd/02-github-actions)

**glibc**: The standard C library of most Linux distributions. Programs built for it do not run on musl as they are. → [Choosing a base image & shrinking it](/modules/06-production-dockerfiles/02-base-images)

**Grace period**: The time between SIGTERM and SIGKILL when a container is stopped, 10 seconds by default. → [PID 1, signals & health checks](/modules/06-production-dockerfiles/03-signals-and-health)

## H

**Health check**: A command that Docker runs regularly to find out if a container can do its job. → [PID 1, signals & health checks](/modules/06-production-dockerfiles/03-signals-and-health)

**Host network**: Mode without network isolation: the container uses the host's network directly. → [User-defined networks & DNS](/modules/04-networking/02-networks-and-dns)

## I

**Image**: A read-only template: files in layers plus configuration such as the start command. → [Images, containers & registries](/modules/01-first-containers/02-images-and-registries)

**Image index**: A list of manifests, one per platform, behind a single tag. Also called manifest list. → [Multi-platform images](/modules/07-buildkit/03-multi-platform)

**Ingress**: A Kubernetes object that routes HTTP requests from outside to services. → [Kubernetes: pods, deployments & services](/modules/12-orchestration/02-kubernetes-core)

**Init process**: PID 1. It must react to signals and clean up finished child processes. → [PID 1, signals & health checks](/modules/06-production-dockerfiles/03-signals-and-health)

**Internal network**: A Docker network without a route to the outside. → [Requirements & container design](/modules/13-capstone/01-design)

## K

**k3s**: A small, complete Kubernetes distribution, used in this course inside a container. → [Lab: Kubernetes in a container](/modules/12-orchestration/lab)

**Kubernetes**: The most widely used orchestrator: you declare a desired state, controllers work towards it. → [Kubernetes: pods, deployments & services](/modules/12-orchestration/02-kubernetes-core)

## L

**Label**: Key and value attached to images, containers or Kubernetes objects, used for metadata and selection. → [Kubernetes: pods, deployments & services](/modules/12-orchestration/02-kubernetes-core)

**latest**: The tag Docker assumes when you give none. It does not mean newest. → [Tagging & pushing images](/modules/02-building-images/04-tags-and-pushing)

**Layer**: The file changes of one build step. Layers are stacked and shared between images. → [Layers & the build cache](/modules/02-building-images/02-layers-and-cache)

**Liveness probe**: Kubernetes asks: is the process stuck? A failure restarts the container. → [Probes, rollouts & configuration](/modules/12-orchestration/03-rollouts-and-probes)

**Logging driver**: Decides where the output of containers goes. The default `json-file` needs rotation settings. → [Logs & logging drivers](/modules/11-operations/01-logging)

## M

**Manifest**: The JSON document that lists the layers and configuration of an image. → [OverlayFS & the OCI image format](/modules/09-internals/03-overlayfs-and-oci)

**Mount**: Making a volume, folder or memory area visible at a path in the container. → [Bind mounts, tmpfs & permissions](/modules/03-data/02-bind-mounts)

**Multi-platform image**: One tag with variants for several CPU architectures. → [Multi-platform images](/modules/07-buildkit/03-multi-platform)

**Multi-stage build**: Several `FROM` lines in one Dockerfile. Build tools stay behind, only results are copied. → [Multi-stage builds](/modules/06-production-dockerfiles/01-multi-stage)

**musl**: The small C library of Alpine. → [Choosing a base image & shrinking it](/modules/06-production-dockerfiles/02-base-images)

## N

**Named volume**: Storage with a name that Docker manages and that outlives containers. → [The writable layer & named volumes](/modules/03-data/01-volumes)

**Namespace (kernel)**: Gives a process its own view of processes, network, mounts, users and more. → [Namespaces: what a process can see](/modules/09-internals/01-namespaces)

**Namespace (Kubernetes)**: A named area of a cluster that separates objects of teams or applications. → [Kubernetes: pods, deployments & services](/modules/12-orchestration/02-kubernetes-core)

## O

**OCI**: Open Container Initiative: the open standards for images, runtimes and registries. → [OverlayFS & the OCI image format](/modules/09-internals/03-overlayfs-and-oci)

**OOM kill**: The kernel ends a process because its memory limit is reached. Exit code 137. → [Resource limits & metrics](/modules/11-operations/02-limits-and-metrics)

**Orchestrator**: Software that places, connects, restarts and updates containers across several machines. → [Why orchestrators exist (and Swarm)](/modules/12-orchestration/01-why-orchestrate)

**OverlayFS**: The Linux filesystem that stacks read-only layers and a writable one into a single tree. → [OverlayFS & the OCI image format](/modules/09-internals/03-overlayfs-and-oci)

## P

**PaaS**: Platform as a service: you hand over an image or code, the provider runs it. → [Compose, PaaS or Kubernetes?](/modules/12-orchestration/04-choosing-a-platform)

**PID 1**: The first process in a container. When it ends, the container ends. → [PID 1, signals & health checks](/modules/06-production-dockerfiles/03-signals-and-health)

**Pod**: The smallest unit in Kubernetes: one or more containers with a shared network address. → [Kubernetes: pods, deployments & services](/modules/12-orchestration/02-kubernetes-core)

**Port publishing**: Forwarding a port of the host to a port of a container (`-p`). → [Ports, localhost & publishing](/modules/04-networking/01-ports-and-localhost)

**Profile**: A label in Compose that keeps optional services off until you ask for them. → [Config, profiles & multiple files](/modules/05-compose/03-config-and-profiles)

**Promotion**: Giving an already tested image the next tag instead of building it again. → [Tags, promotion & deploying to a server](/modules/08-cicd/03-release-and-deploy)

**Provenance**: A record of how, from what and by whom an image was built. → [Scanning, SBOMs, provenance & signing](/modules/10-security/04-supply-chain)

**Prune**: Delete unused objects of one kind. Read what counts as unused first. → [Restart policies, upgrades & disk hygiene](/modules/11-operations/04-reliability-and-disk)

## Q

**QEMU**: An emulator that lets the build run programs for another CPU, slowly. → [Multi-platform images](/modules/07-buildkit/03-multi-platform)

## R

**Readiness probe**: Kubernetes asks: can this pod take requests now? A failure removes it from the service, without a restart. → [Probes, rollouts & configuration](/modules/12-orchestration/03-rollouts-and-probes)

**Registry**: A server that stores and distributes images. → [Images, containers & registries](/modules/01-first-containers/02-images-and-registries)

**Repository**: A set of related images with one name in a registry, distinguished by tags. → [Tagging & pushing images](/modules/02-building-images/04-tags-and-pushing)

**Restart policy**: Tells Docker if and when to start a container again after it exits. → [Restart policies, upgrades & disk hygiene](/modules/11-operations/04-reliability-and-disk)

**Reverse proxy**: A server that accepts requests and passes them on to the right backend. → [One front door: a reverse proxy](/modules/04-networking/03-reverse-proxy)

**Rolling update**: Replacing instances one after another so that the service stays available. → [Probes, rollouts & configuration](/modules/12-orchestration/03-rollouts-and-probes)

**Rootless mode**: Running the Docker daemon itself as a normal user. → [Least privilege at runtime](/modules/10-security/02-least-privilege)

**runc**: The program that finally creates the namespaces and cgroups and starts the process. → [containerd, runc & what dockerd does](/modules/09-internals/04-runtimes)

## S

**SBOM**: Software bill of materials: a list of all packages in an image. → [Scanning, SBOMs, provenance & signing](/modules/10-security/04-supply-chain)

**scratch**: The empty base image, for programs that need nothing else. → [Choosing a base image & shrinking it](/modules/06-production-dockerfiles/02-base-images)

**seccomp**: A kernel filter for system calls. Docker's default profile blocks dangerous and rarely needed ones. → [Least privilege at runtime](/modules/10-security/02-least-privilege)

**Secret**: A confidential value. Pass it as a file at runtime or as a secret mount during the build. → [Secrets that stay secret](/modules/10-security/03-secrets)

**Service**: In Compose, a definition from which containers are started. In Kubernetes, a stable address for a set of pods. → [From docker run to compose.yaml](/modules/05-compose/01-compose-basics)

**Service container**: A database or similar that a CI job starts next to the tests. → [Testing with containers](/modules/08-cicd/01-testing-with-containers)

**Shell form**: A command as plain text, run through `/bin/sh -c`. The shell may then keep signals from your process. → [CMD, ENTRYPOINT, ENV & ARG](/modules/02-building-images/03-cmd-entrypoint-env)

**Shim**: A small process per container that keeps it running when containerd or dockerd restarts. → [containerd, runc & what dockerd does](/modules/09-internals/04-runtimes)

**SIGKILL**: The signal that ends a process at once. It cannot be handled. → [PID 1, signals & health checks](/modules/06-production-dockerfiles/03-signals-and-health)

**SIGTERM**: The polite request to stop. The process can finish its work first. → [PID 1, signals & health checks](/modules/06-production-dockerfiles/03-signals-and-health)

**SSRF**: Server-side request forgery: tricking a server into sending requests to internal addresses. → [Requirements & container design](/modules/13-capstone/01-design)

**Stage**: One section of a Dockerfile, from `FROM` to the next `FROM`. → [Multi-stage builds](/modules/06-production-dockerfiles/01-multi-stage)

**StatefulSet**: The Kubernetes object for pods with a fixed identity and their own storage. → [Kubernetes: pods, deployments & services](/modules/12-orchestration/02-kubernetes-core)

**Swarm**: The orchestrator built into Docker. → [Why orchestrators exist (and Swarm)](/modules/12-orchestration/01-why-orchestrate)

## T

**Tag**: A readable, movable name for an image version. → [Tagging & pushing images](/modules/02-building-images/04-tags-and-pushing)

**tmpfs**: A mount that lives in memory and vanishes with the container. → [Bind mounts, tmpfs & permissions](/modules/03-data/02-bind-mounts)

## U

**UID**: The number of a user. File permissions compare numbers, not names. → [Bind mounts, tmpfs & permissions](/modules/03-data/02-bind-mounts)

**User namespace**: Maps root in the container to an unprivileged user on the host. → [Namespaces: what a process can see](/modules/09-internals/01-namespaces)

## V

**veth pair**: A virtual network cable between a container and a bridge. → [Namespaces: what a process can see](/modules/09-internals/01-namespaces)

**Virtual machine**: A complete emulated computer with its own kernel. Stronger isolation, more overhead. → [What a container is (and is not)](/modules/01-first-containers/01-what-is-a-container)

**Volume**: Storage that is independent of a container's life. See named volume and anonymous volume. → [The writable layer & named volumes](/modules/03-data/01-volumes)

## W

**Watch**: `docker compose watch` copies changed files into containers or rebuilds them. → [The development loop: watch & debug](/modules/05-compose/04-dev-loop)

**Writable layer**: The thin layer on top of the image that belongs to one container and is deleted with it. → [The writable layer & named volumes](/modules/03-data/01-volumes)

**WSL 2**: Windows Subsystem for Linux: the Linux VM in which Docker Desktop runs on Windows. → [Set up your environment](/start/setup)

## Z

**Zombie process**: A finished process whose parent has not collected its exit code. → [PID 1, signals & health checks](/modules/06-production-dockerfiles/03-signals-and-health)
