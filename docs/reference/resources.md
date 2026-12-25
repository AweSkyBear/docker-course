# Further resources

A short list on purpose. Everything here is free unless marked, and most of it is the primary source.

## Official documentation

| Resource | Use it for |
| --- | --- |
| [Docker documentation](https://docs.docker.com/) | The starting point for everything |
| [Dockerfile reference](https://docs.docker.com/reference/dockerfile/) | The exact behaviour of every instruction |
| [Compose file reference](https://docs.docker.com/reference/compose-file/) | Every key of `compose.yaml` |
| [docker CLI reference](https://docs.docker.com/reference/cli/docker/) | Every command and flag |
| [Building best practices](https://docs.docker.com/build/building/best-practices/) | A second opinion on your Dockerfile |
| [Docker Engine security](https://docs.docker.com/engine/security/) | Capabilities, seccomp, rootless mode |
| [Docker Hub](https://hub.docker.com/) | Documentation of official images: variables, paths, tags |
| [Kubernetes documentation](https://kubernetes.io/docs/home/) | Concepts, tasks and an interactive tutorial |
| [GitHub Actions documentation](https://docs.github.com/actions) | Workflow syntax, permissions, secrets |

## Standards and building blocks

- [Open Container Initiative](https://opencontainers.org/): the specifications for images, runtimes and registries
- [containerd](https://containerd.io/) and [runc](https://github.com/opencontainers/runc): what runs below Docker
- [BuildKit](https://github.com/moby/buildkit): the build engine, with documentation of all cache and output types
- [Linux man pages](https://man7.org/linux/man-pages/): `namespaces(7)`, `cgroups(7)` and `capabilities(7)` are the originals

## Security

- [OWASP Docker Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Docker_Security_Cheat_Sheet.html): rules with reasons
- [OWASP SSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html): background for the capstone
- [Trivy](https://trivy.dev/): open-source scanner for images, files and configuration
- [Sigstore](https://www.sigstore.dev/): signing and verifying images
- [SLSA](https://slsa.dev/): levels of trust for build pipelines
- [CIS Benchmarks](https://www.cisecurity.org/cis-benchmarks): detailed hardening lists (free with registration)

## Practice

- [Play with Docker](https://labs.play-with-docker.com/): a Docker host in the browser, for a few hours (needs a Docker account)
- [Awesome Compose](https://github.com/docker/awesome-compose): example Compose files. Good for ideas, not hardened for production
- [k3s](https://k3s.io/) and [kind](https://kind.sigs.k8s.io/): small Kubernetes clusters for your machine

## Tools worth knowing

| Tool | What it does |
| --- | --- |
| [dive](https://github.com/wagoodman/dive) | Shows what each layer of an image adds |
| [hadolint](https://github.com/hadolint/hadolint) | Linter for Dockerfiles |
| [Testcontainers](https://testcontainers.com/) | Starts real databases from your tests |
| [Renovate](https://docs.renovatebot.com/) | Opens pull requests for new base images and digests |
| [Caddy](https://caddyserver.com/docs/) and [Traefik](https://doc.traefik.io/traefik/) | Reverse proxies with automatic HTTPS |

## Books and videos

- *Docker Deep Dive* and *The Kubernetes Book* by Nigel Poulton (paid): compact and updated regularly
- *Container Security* by Liz Rice (paid): the best explanation of what isolates a container
- [Fireship](https://www.youtube.com/@Fireship) and [TechWorld with Nana](https://www.youtube.com/@TechWorldwithNana) on YouTube: short
  overviews and long tutorials. Several of their videos are embedded in this course

::: tip Check the date
A tutorial that uses `docker-compose` with a hyphen, a `version:` line at the top of the Compose file, or `--link` is several years
old. The ideas may still be good, the syntax is not.
:::
