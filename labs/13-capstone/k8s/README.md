# Dockyard on Kubernetes (optional, M8)

Uses the k3s-in-a-container cluster from `labs/12-orchestration`, or any cluster you already have.
Plain manifests for learning: one database pod without replication, no Ingress, no NetworkPolicy.
`check.mjs` does not cover this folder.

```bash
# 1. Build the images. They are named dockyard/dockyard-app:dev and dockyard/dockyard-proxy:dev.
docker buildx bake --load

# 2. Make them available to the cluster. For k3s in a container called k3s:
docker save -o dockyard.tar dockyard/dockyard-app:dev dockyard/dockyard-proxy:dev
docker cp dockyard.tar k3s:/tmp/dockyard.tar
docker exec k3s ctr images import /tmp/dockyard.tar

# 3. Namespace first, then the secret (never committed), then the rest.
kubectl create namespace dockyard
kubectl -n dockyard create secret generic dockyard --from-literal=db_password=change-me --from-literal=admin_token=change-me-too-please
kubectl apply -f k8s/dockyard.yaml
kubectl -n dockyard rollout status deployment/api
kubectl -n dockyard port-forward service/proxy 8080:8080
```

Remove it with `kubectl delete namespace dockyard`. That includes the database volume.
