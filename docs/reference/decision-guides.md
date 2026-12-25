# Decision guides

Each table gives a recommendation for a situation, and the lesson with the reasons. Where one answer is right most of the
time, it comes first as the default.

## Volume, bind mount or tmpfs?

**Default: a named volume for data, nothing for everything else.**

| Situation | Use | Read |
| --- | --- | --- |
| Database files, uploads, anything that must survive | **Named volume** | [Volumes](/modules/03-data/01-volumes) |
| Source code you edit on the host while the container runs | **Bind mount**, or `docker compose watch` | [Bind mounts](/modules/03-data/02-bind-mounts), [dev loop](/modules/05-compose/04-dev-loop) |
| One configuration file from the host | **Bind mount, read-only** (`:ro`) | [Bind mounts](/modules/03-data/02-bind-mounts) |
| Temporary files in a container with a read-only filesystem | **tmpfs** | [Least privilege](/modules/10-security/02-least-privilege) |
| `node_modules` next to a bind-mounted source folder | **Volume** on that subfolder | [Dev loop](/modules/05-compose/04-dev-loop) |
| Files that several servers need at once | None of these. Object storage or a network filesystem | [Choosing a platform](/modules/12-orchestration/04-choosing-a-platform) |

| | Named volume | Bind mount | tmpfs |
| --- | --- | --- | --- |
| Where the data is | Managed by Docker | A path you choose on the host | Memory |
| Speed on Windows and macOS | Good | Slower, crosses the VM boundary | Very good |
| First use on an empty target | Filled with the image's content | Hides the image's content | Empty |
| Survives `docker rm` | Yes | Yes | No |

## CMD or ENTRYPOINT?

**Default: `CMD` in exec form, no `ENTRYPOINT`.**

| Situation | Use | Read |
| --- | --- | --- |
| An application image: API, worker, website | `CMD ["node", "server.mjs"]` | [CMD & ENTRYPOINT](/modules/02-building-images/03-cmd-entrypoint-env) |
| An image that behaves like a command-line tool | `ENTRYPOINT ["mytool"]` plus `CMD ["--help"]` | [CMD & ENTRYPOINT](/modules/02-building-images/03-cmd-entrypoint-env) |
| Preparation is needed before every start | `ENTRYPOINT ["/entrypoint.sh"]`, and the script ends with `exec "$@"` | [PID 1 & signals](/modules/06-production-dockerfiles/03-signals-and-health) |
| One image with several roles | `CMD` for the main one, override it with `command:` | [Capstone design](/modules/13-capstone/01-design) |
| You need shell features such as `&&` | A script file. Not the shell form, which swallows signals | [PID 1 & signals](/modules/06-production-dockerfiles/03-signals-and-health) |

## Which base image?

**Default: the official image of your language, in the `slim` or `alpine` variant, with at least the major version in the tag.**

| Situation | Use | Read |
| --- | --- | --- |
| Pure JavaScript, Go tools, small utilities | `-alpine` | [Base images](/modules/06-production-dockerfiles/02-base-images) |
| Python with compiled wheels, native Node addons, anything that expects glibc | `-slim` (Debian) | [Base images](/modules/06-production-dockerfiles/02-base-images) |
| A static binary: Go, Rust with musl | `scratch` or distroless `static` | [Recipes](/modules/06-production-dockerfiles/04-recipes-by-language) |
| No shell and no package manager wanted in production | Distroless, or a hardened image of a vendor | [Base images](/modules/06-production-dockerfiles/02-base-images) |
| The build stage | The full image. It is thrown away | [Multi-stage](/modules/06-production-dockerfiles/01-multi-stage) |
| Static files | `nginx:alpine` or its unprivileged variant | [Recipes](/modules/06-production-dockerfiles/04-recipes-by-language) |

Alpine uses musl instead of glibc. When a prebuilt binary fails with a confusing `not found`, that is usually why.

## Which network mode?

**Default: a user-defined bridge network. Compose creates one for you.**

| Situation | Use | Read |
| --- | --- | --- |
| Containers that talk to each other on one host | **User-defined bridge** | [Networks & DNS](/modules/04-networking/02-networks-and-dns) |
| A database that must not reach or be reached from outside | Bridge with **`internal: true`** | [Capstone design](/modules/13-capstone/01-design) |
| A batch job on untrusted input that needs no network | **`none`** | [Least privilege](/modules/10-security/02-least-privilege) |
| Very high packet rates or many dynamic ports, on Linux | **`host`**. You give up isolation and port mapping | [Networks & DNS](/modules/04-networking/02-networks-and-dns) |
| Debugging a container that has no tools | **`container:<name>`** from a toolbox image | [Debugging](/modules/11-operations/03-debugging) |
| Containers on several hosts | **overlay** (Swarm), or a Kubernetes network | [Why orchestrate](/modules/12-orchestration/01-why-orchestrate) |

Avoid the default network called `bridge`: it has no DNS by container name.

**Publishing:** `127.0.0.1:8080:80` unless other machines must connect. `8080:80` listens on all interfaces.

## Compose, Swarm, Kubernetes or PaaS?

**Default: a PaaS if you do not want to run servers, Compose on one server if you do.**

| Situation | Use | Read |
| --- | --- | --- |
| Development on your machine | **Compose** | [Compose basics](/modules/05-compose/01-compose-basics) |
| One application, small team, no operations people | **PaaS** (Cloud Run, Render, Fly.io, …) | [Choosing a platform](/modules/12-orchestration/04-choosing-a-platform) |
| One server is enough, and short interruptions during a deployment are fine | **Compose** in production | [Release & deploy](/modules/08-cicd/03-release-and-deploy) |
| A few servers, simple needs, you know Compose | **Swarm**. It is maintained, but its ecosystem is small | [Swarm](/modules/12-orchestration/01-why-orchestrate) |
| Many services and teams, autoscaling, people to run it | **Kubernetes**, preferably managed | [Kubernetes core](/modules/12-orchestration/02-kubernetes-core) |
| "We might need it later" | Not Kubernetes yet. Your images work there unchanged | [Choosing a platform](/modules/12-orchestration/04-choosing-a-platform) |

## Where do configuration and secrets go?

| What | Where | Not here | Read |
| --- | --- | --- | --- |
| Settings that differ per environment | Environment variables (`environment:`, `env_file:`) | In the image | [Config & profiles](/modules/05-compose/03-config-and-profiles) |
| Defaults that suit every environment | `ENV` in the Dockerfile, or the code | | [ENV & ARG](/modules/02-building-images/03-cmd-entrypoint-env) |
| Password or key at runtime | A **secret file**, `*_FILE` convention | `ENV`, git, command line | [Secrets](/modules/10-security/03-secrets) |
| Token during the build | `RUN --mount=type=secret` | `ARG`, `COPY` followed by `rm` | [Build secrets](/modules/07-buildkit/02-secrets-and-outputs) |
| Secrets in GitHub Actions | Repository or environment secrets, or OIDC | The workflow file | [GitHub Actions](/modules/08-cicd/02-github-actions) |
| Secrets in Kubernetes | A Secret mounted as a volume, plus encryption at rest | ConfigMap | [Rollouts & configuration](/modules/12-orchestration/03-rollouts-and-probes) |

## Which build cache backend?

**Default: the local cache on your machine, `type=gha` in GitHub Actions.**

| Situation | Use | Remember |
| --- | --- | --- |
| Building locally | Nothing, it is automatic | Order the Dockerfile well first: [layers & cache](/modules/02-building-images/02-layers-and-cache) |
| GitHub Actions, moderate cache size | `type=gha,mode=max` | Size limit per repository. Use one `scope` per image |
| Other CI systems, or a cache shared by several | `type=registry,ref=…,mode=max` | Needs permission to push |
| You want no extra artifact | `type=inline` | Caches only the final stage |
| A folder that the CI system stores itself | `type=local` | It grows unless you replace it |
| Speeding up `npm ci`, `pip install`, `go build` | `RUN --mount=type=cache` | Not exported by any backend above. Helps where the builder persists |

More in [cache mounts](/modules/07-buildkit/01-buildkit) and [GitHub Actions](/modules/08-cicd/02-github-actions).

## Which restart policy?

| Policy | Behaviour | Use for |
| --- | --- | --- |
| `no` (default) | Never restarts | One-off jobs, migrations, development |
| `on-failure[:n]` | After a non-zero exit code, at most `n` times | Jobs that may fail temporarily |
| **`unless-stopped`** | Always, also after a reboot, except when you stopped it | Services on a server |
| `always` | Like above, but a manually stopped container also returns when the daemon restarts | Rarely needed |

An unhealthy container is **not** restarted by any of these: policies react to an exit, not to a health check. See
[restart policies](/modules/11-operations/04-reliability-and-disk).

## Which tag?

**Default: deploy a commit SHA, let people read a version.**

| Tag | Moves? | Good for | Not for |
| --- | --- | --- | --- |
| `3f9c2d1…` (commit SHA) | never | Deployments, rollbacks | Reading aloud |
| `1.4.2` | should not | Releases for other people | Every commit |
| `1.4`, `1` | yes | Users who want automatic fixes | Your own production |
| `main` | yes | "The newest tested build" | Production |
| `latest` | yes | Trying something out | Everything else |
| `@sha256:…` (digest) | cannot | Exact pins, together with an update bot | Pins that nobody updates |

More in [tagging & pushing](/modules/02-building-images/04-tags-and-pushing) and
[tags & promotion](/modules/08-cicd/03-release-and-deploy).
