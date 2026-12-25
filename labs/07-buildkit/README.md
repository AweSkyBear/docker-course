# Lab 07 · Faster, safer builds

Two small services (`api`, `worker`) from one repository. Speed up their install step, build with a secret that does
not leak, export the build result as files, and build everything with one command. Full guide:
`docs/modules/07-buildkit/lab.md`.

## Run it

```bash
docker build --target deps .                                      # fills the npm cache mount
docker build --target offline-proof .                             # same install with --network=none

docker build -f Dockerfile.secrets --target leaky --build-arg API_TOKEN=tok_not_a_real_secret -t dc07-leaky .
docker history --no-trunc dc07-leaky                              # the token is right there

docker buildx bake --print                                        # show the plan
docker buildx bake                                                # build dc07/api:dev and dc07/worker:dev
docker buildx bake artifact                                       # write out/api.mjs and out/worker.mjs
```

## Tour

| File | What it is |
| --- | --- |
| `Dockerfile` | Cache mount, an install without network, an artefact stage, two service images |
| `Dockerfile.before` | The api without any of this, for comparison |
| `Dockerfile.secrets` | The same step with a leaking `ARG` and with a secret mount |
| `docker-bake.hcl` | Targets `api`, `worker`, `artifact` and the two-platform `release` |
| `src/` | The services; esbuild bundles each into a single file |
| `check.mjs` | `node check.mjs` verifies all of it except the two-platform build |

## Exercises

1. Make a build fail when the secret is missing, and explain why that is better than an empty token.
2. Add a third service to the bake file without repeating settings.
3. Use a matrix to replace the `api` and `worker` targets.
4. Replace the base image from the command line with a named context.
5. Optional: build for `linux/amd64` and `linux/arm64` (downloads a second Node base image, about 60 MB).

Solutions are in the lab page.

## Troubleshooting

- **`docker-bake.hcl` asks for permission to write files**: newer Buildx versions protect paths outside the project folder.
  The lab writes to `./out`, which is allowed.
- **`Multi-platform build is not supported for the docker driver`**: turn on the containerd image store, or create a builder with
  `docker buildx create --name dc07-builder --driver docker-container`.
- **`offline-proof` fails with `ENOTCACHED`**: the cache mount is empty, which is also what `--no-cache` causes for the
  stage it applies to. Run `docker build --no-cache --target deps .` once to fill it, then build `offline-proof` without `--no-cache`.

## Clean up

```bash
docker image rm dc07-leaky dc07-safe dc07/api:dev dc07/worker:dev
```
Then delete the `out` folder.
