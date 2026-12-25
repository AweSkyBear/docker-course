# Lab 12 · Kubernetes in a container

Start a real single-node Kubernetes cluster (k3s) as one container, deploy a small app with three
replicas, break it, update it and roll it back. The guided version is in the course: *Module 12 → Lab*.

**Needs:** Docker with cgroup v2 (current Docker Desktop has it), internet access, about 1.5 GB of free
disk. The k3s image is roughly 90 MB to download and several times that unpacked. It runs
**privileged**: fine for a lab machine, never a pattern for production.

## A shorter kubectl

`kubectl` is already inside the k3s container. Define a shortcut for this terminal session:

```bash
# bash / zsh
k() { docker compose exec k3s kubectl "$@"; }
```

```powershell
# PowerShell
function k { docker compose exec k3s kubectl @args }
```

## Run it

```bash
cd labs/12-orchestration

# 1. Three versions of the app. v3 is broken on purpose: it starts, but never becomes ready.
docker build --provenance=false --build-arg VERSION=v1 -t dc12-hello:v1 app
docker build --provenance=false --build-arg VERSION=v2 -t dc12-hello:v2 app
docker build --provenance=false --build-arg VERSION=v3 --build-arg BROKEN=1 -t dc12-hello:v3 app

# 2. The cluster
docker compose up -d --wait
k get nodes

# 3. Get the images into the cluster (this folder is mounted at /lab, the working directory)
docker save -o images.tar dc12-hello:v1 dc12-hello:v2 dc12-hello:v3
docker compose exec k3s ctr images import images.tar

# 4. Deploy
k apply -f k8s/
k rollout status deployment/hello
curl http://localhost:8080          # PowerShell: curl.exe
```

## Tour

| File | What to look at |
| --- | --- |
| `compose.yaml` | k3s as a service: privileged, tmpfs, the published NodePort, a health check that waits for the node |
| `k8s/config.yaml` | ConfigMap, becomes environment variables |
| `k8s/deployment.yaml` | replicas, rolling update strategy, probes, preStop, requests and limits |
| `k8s/service.yaml` | NodePort 30080, selector, named target port |
| `app/server.mjs` | `/livez`, `/readyz`, `POST /wedge`, SIGTERM handling |

## Exercises

1. Scale to 5 and back: `k scale deployment/hello --replicas=5`.
2. Delete a pod and watch the replacement: `k get pods -w` in a second terminal.
3. Update to v2 with `k set image deployment/hello hello=dc12-hello:v2`, then to v3. Who still serves?
4. Undo: `k rollout undo deployment/hello`.
5. Wedge a pod with `curl -X POST http://localhost:8080/wedge` and watch `RESTARTS`.
6. Change `GREETING` in `k8s/config.yaml` and apply it. Why does nothing change?

## Automated check

`node check.mjs` (Node 24) runs all of the above in a separate throwaway cluster on port 18121 and
removes it, except for the k3s image. `--keep` leaves the cluster up. On failure it prints pods, events and
the k3s log.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `k3s` never becomes healthy | `docker compose logs k3s`. Usual causes: cgroup v1 host, no internet access, full disk |
| `ErrImagePull` / `ImagePullBackOff` | The image was not imported, or the tag differs: `docker compose exec k3s ctr images ls -q` |
| `images.tar: no such file` | Run `docker save` in this folder, next to `compose.yaml` |
| Pods stay `Pending` | `k describe pod <name>`: often a node taint because the disk is nearly full |
| Port 8080 is taken | Set `WEB_PORT` before `docker compose up` |
| Port answers nothing | `k get pods`: a Service without ready pods refuses connections |

## Clean up

```bash
docker compose down -v
docker rmi dc12-hello:v1 dc12-hello:v2 dc12-hello:v3 rancher/k3s:v1.37.4-k3s1
rm images.tar
```

`docker compose stop` and `start` pause and resume the cluster. After `down`, the cluster is gone and you
start again from step 2.
