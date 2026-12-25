# Kubernetes: pods, deployments & services

> After this lesson you can read a Kubernetes manifest, translate a Compose service into Kubernetes objects,
> and use a dozen kubectl commands to see what a cluster is doing.

## Why it matters

You join a project and open its `k8s/` folder. Eleven YAML files, 600 lines, for an app that has two
services. In Compose this was 25 lines. Everything looks unfamiliar, although you know every *thing* it
describes: images, ports, environment variables, health checks, volumes.

Kubernetes splits what Compose puts into one block into several small objects, each with one job. Once you
know the five or six that matter and how they find each other, those 600 lines become readable. That is the
goal of this lesson.

## Anatomy of a cluster

```text
Control plane                             Node (one of many)
┌───────────────────────────────┐        ┌──────────────────────────────┐
│ API server   ◀── kubectl      │◀──────▶│ kubelet    starts containers │
│ etcd         stores all state │        │ containerd runs them         │
│ scheduler    picks nodes      │        │ kube-proxy routes Services   │
│ controllers  the loops        │        │ your pods                    │
└───────────────────────────────┘        └──────────────────────────────┘
```

- The **API server** is the only door. `kubectl`, the nodes and all controllers talk to it, and to nobody else.
- **etcd** is the database with the desired and the observed state.
- **Controllers** are the reconciliation loops from the
  [previous lesson](/modules/12-orchestration/01-why-orchestrate), one per kind of object.
- The **kubelet** on each node is told which pods belong to it, and starts them through **containerd**. That is
  the same runtime Docker uses. Docker itself is not needed on the nodes, and your images work unchanged,
  because both sides follow the OCI standard.

::: tip Did Kubernetes not drop Docker?
It removed the adapter that let a node use Docker Engine as its runtime (in version 1.24). Images built with
`docker build` were never affected.
:::

## The objects you need

### Pod: the smallest unit

A **pod** is one or more containers that are always scheduled together. They share a network namespace (one
IP address, a common `localhost`) and can share volumes. That is the same mechanism you used for the debug
sidecar in [module 11](/modules/11-operations/03-debugging).

Most pods contain exactly one container. A second one is justified if it is a true helper of the first, such
as a proxy or a log shipper (a **sidecar**). API and database do *not* belong in one pod: you could never
scale or update them separately.

Pods are disposable. They are never repaired or moved, only replaced, and the replacement has a new name and
a new IP address. So you hardly ever create pods directly.

### Deployment: keep N pods running

A **Deployment** contains a pod template and a number. It creates a **ReplicaSet**, whose loop keeps exactly
that number of pods alive. When you change the template, the Deployment creates a *new* ReplicaSet and shifts
the pods over gradually. The old one remains with zero pods and serves as the way back.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
spec:
  replicas: 3
  selector:
    matchLabels:
      app: api            # which pods belong to me?
  template:               # from here on: the pod
    metadata:
      labels:
        app: api          # must match the selector
    spec:
      containers:
        - name: api
          image: ghcr.io/acme/api:1.4.2
          ports:
            - name: http
              containerPort: 3000
          env:
            - name: DATABASE_HOST
              value: db
```

### Labels: how objects find each other

Notice that the Deployment does not list its pods. It has a **selector**: "all pods with the label
`app: api`". Services do the same. Labels are the glue of Kubernetes, and a typing error in one is the most
common reason for "everything is running, but nothing answers".

### Service: a stable name in front of changing pods

Pods come and go, so clients need a fixed address. A **Service** provides a DNS name and a virtual IP, and
spreads connections over all pods that match its selector **and are ready**.

```yaml
apiVersion: v1
kind: Service
metadata:
  name: api
spec:
  selector:
    app: api
  ports:
    - port: 80            # http://api, for other pods
      targetPort: http    # the named port of the container
```

| Type | Reachable from | Use |
| --- | --- | --- |
| `ClusterIP` (default) | Inside the cluster only | Almost everything |
| `NodePort` | Port 30000–32767 on every node | Labs and special cases |
| `LoadBalancer` | Outside, through a load balancer of the cloud | The entrance to the cluster |

The balancing works per *connection*. A client that keeps one connection open, for example with gRPC or
HTTP/2, stays with the same pod.

### Ingress and Gateway API: HTTP from outside

One cloud load balancer per service would be expensive. An **Ingress** describes HTTP routing instead: host
`shop.example.com`, path `/api`, goes to Service `api`. The object alone does nothing. A **controller** that you
install (Traefik, HAProxy, a cloud's own, and others) reads it and does the actual proxying.

There is a successor. The Kubernetes project recommends the **Gateway API** for new setups. The Ingress API
remains supported but is frozen, so it gets no new features. The widely used `ingress-nginx` controller was
retired in March 2026. If you find it in a cluster, plan a replacement.

### Namespace: folders for objects

A **namespace** groups objects, allows equal names side by side (`shop-staging`, `shop-prod`) and is the unit
for permissions and quotas. By itself it is not a network barrier: pods in different namespaces can reach each
other, unless a NetworkPolicy forbids it. Within one namespace, `http://api` is enough. Across namespaces you
write `http://api.shop-prod`.

## From Compose to Kubernetes

| Compose | Kubernetes | Watch out for |
| --- | --- | --- |
| `services.api` | Deployment + Service | Two objects instead of one |
| `image`, `build` | `image` | No build: push to a registry first |
| `command` | `args` | Kubernetes `command` replaces the **ENTRYPOINT** |
| `entrypoint` | `command` | See above. A classic mix-up |
| `environment`, `env_file` | `env`, `envFrom` with ConfigMap / Secret | Values must be strings: quote numbers |
| `ports: '8080:80'` | Service plus Ingress or Gateway | Nothing is published automatically |
| `healthcheck` | Readiness and liveness probes | `HEALTHCHECK` in the image is **ignored** |
| `depends_on` | Nothing equivalent | Apps must retry their connections |
| `restart: always` | Default behaviour in a Deployment | |
| `volumes` (named) | PersistentVolumeClaim | |
| `mem_limit`, `cpus` | `resources.limits` and `requests` | `requests` drive the scheduling |
| A one-off `run --rm` | Job, or CronJob with a schedule | |
| Project name | Namespace | |

The row about `depends_on` surprises most people. In a cluster everything can restart at any time, so an
order at startup would not help you. An app has to tolerate that its database is missing for a while.

## Manifests and apply

Every object has the same four parts: `apiVersion`, `kind`, `metadata` and (nearly always) `spec`. The last
one is the desired state. The cluster adds a `status`, the observed state. You send files with:

```bash
kubectl apply -f k8s/          # create or update everything in the folder
kubectl diff -f k8s/           # what would change?
kubectl delete -f k8s/         # remove it again
```

`apply` is repeatable: run it ten times and the result stays the same. Keep the files in Git and treat the
cluster as a copy. For an unknown field, ask the cluster itself:
`kubectl explain deployment.spec.strategy`.

::: tip 🌉 Bridge
`kubectl apply` is comparable to `docker compose up -d`: it reads files, compares and changes only what differs.
The difference: Compose does the work itself and exits. `kubectl apply` only delivers your wish. The work
happens *afterwards*, in the cluster. So "applied successfully" does not mean "running".
:::

## kubectl essentials

| You know | In Kubernetes |
| --- | --- |
| `docker ps` | `kubectl get pods` (with `-o wide`, `-w`, `-A`) |
| `docker inspect` | `kubectl describe pod NAME`, `kubectl get pod NAME -o yaml` |
| `docker logs -f` | `kubectl logs -f NAME`, or `kubectl logs deploy/api` |
| Logs of the crashed run | `kubectl logs NAME --previous` |
| `docker exec -it X sh` | `kubectl exec -it NAME -- sh` |
| A debug sidecar | `kubectl debug -it NAME --image=alpine:3.22 --target=api` |
| `docker events` | `kubectl get events --sort-by=.lastTimestamp` |
| `docker compose up --scale` | `kubectl scale deployment/api --replicas=5` |
| Publish a port to test | `kubectl port-forward service/api 8080:80` |

The method from [module 11](/modules/11-operations/03-debugging) applies unchanged. `get pods` is state, `logs` is
logs, and `describe` is inspect. The **Events** at the end of `describe` are the best source of all, because the
scheduler and the kubelet record their reasons there.

| Pod status | Meaning | First look |
| --- | --- | --- |
| `Pending` | No suitable node, or a volume is missing | Events in `describe` |
| `ImagePullBackOff` | Wrong name or tag, or no credentials for the registry | Events in `describe` |
| `CrashLoopBackOff` | The container starts and ends again and again | `logs --previous` |
| `Running`, `0/1` ready | The readiness probe fails | `describe`, then the logs |
| `OOMKilled` (as last state) | Memory limit exceeded | `resources.limits.memory` |

## 🎬 Watch

<VideoEmbed id="PziYflu8cB8" title="Kubernetes Explained in 100 Seconds" author="Fireship" />

## ▶ Walkthrough

<SequencePlayer
  title="From kubectl apply to a running pod"
  :actors="[
    { id: 'kubectl', label: 'kubectl', icon: '⌨️' },
    { id: 'api', label: 'API server', icon: '🚪' },
    { id: 'ctrl', label: 'Controllers', icon: '🔁' },
    { id: 'sched', label: 'Scheduler', icon: '🧭' },
    { id: 'kubelet', label: 'kubelet', icon: '🖥️' },
  ]"
  :steps="[
    { from: 'kubectl', to: 'api', label: 'apply deployment.yaml', say: 'You send the manifest. The API server validates it and stores it in etcd.' },
    { from: 'api', to: 'kubectl', label: 'deployment.apps/api created', kind: 'res', say: 'You already get your answer. Nothing is running yet. Only your wish has been recorded.' },
    { from: 'api', to: 'ctrl', label: 'new Deployment', kind: 'event', say: 'The Deployment controller watches the API server, notices the new object and creates a ReplicaSet for it.' },
    { from: 'ctrl', to: 'api', label: 'create 3 pods', say: 'The ReplicaSet controller sees zero of three pods and creates three pod objects. They still have no node.' },
    { from: 'api', to: 'sched', label: 'pods without a node', kind: 'event', say: 'The scheduler looks for exactly such pods.' },
    { from: 'sched', to: 'api', label: 'pod 1: node A, pod 2: node B', say: 'It compares the requested resources with the free capacity and writes the chosen node into each pod.' },
    { from: 'api', to: 'kubelet', label: 'a pod for you', kind: 'event', say: 'The kubelet on each node sees that a pod has been assigned to it.' },
    { from: 'kubelet', to: 'kubelet', label: 'pull image, start container', kind: 'self', say: 'Through containerd it pulls the image and starts the container. This is the part you already know from Docker.' },
    { from: 'kubelet', to: 'api', label: 'Running, Ready', kind: 'res', say: 'It reports the status. Now the pod is also added to the Service and receives traffic.' },
    { label: 'Every arrow goes through the API', over: ['kubectl', 'kubelet'], say: 'No component gives orders to another. Each one watches the API server and closes its own small gap. That is why the system survives the failure of any part.' },
  ]"
/>

## Common pitfalls

::: warning The selector does not match the labels
The Service exists, the pods run, and nothing answers. Check with
`kubectl get endpointslices -l kubernetes.io/service-name=api`. If no addresses are listed, compare the
selector with the pod labels.
:::

::: warning Using the latest tag
With `:latest`, Kubernetes pulls the image at every start (`imagePullPolicy: Always` by default), so two pods of
the same Deployment may run different code. And if the text of the manifest does not change, `apply` updates
nothing. Use a unique tag per build.
:::

::: warning Expecting HEALTHCHECK from the Dockerfile to work
Kubernetes ignores it. Without probes in the manifest, a pod counts as ready as soon as its process has
started, and receives traffic too early.
:::

::: warning Commands against the wrong cluster
`kubectl` uses the *current context*. Check `kubectl config current-context` before you change anything, and
display it in your shell prompt if you work with production.
:::

## Quiz

<Quiz :questions="[
  { q: 'Why do you rarely create pods directly?', options: ['Pods cannot have a name', 'A single pod is not replaced when its node fails', 'Pods do not support environment variables', 'Pods can contain only one container'], answer: 1, explain: 'A pod is disposable. A Deployment (through its ReplicaSet) makes sure that a missing pod is replaced by a new one.' },
  { q: 'In Compose you wrote <code>command: node worker.mjs</code>. Which field do you use in Kubernetes to keep the ENTRYPOINT of the image?', options: ['<code>command</code>', '<code>entrypoint</code>', '<code>exec</code>', '<code>args</code>'], answer: 3, explain: 'In Kubernetes, args replaces CMD and command replaces ENTRYPOINT.' },
  { q: 'All pods are running, but the Service has no endpoints. What is the most likely reason?', options: ['The selector does not match the labels, or no pod is ready', 'The Service has the wrong name', 'The pods are on different nodes', 'etcd is full'], answer: 0, explain: 'A Service sends traffic only to pods that match its selector and pass the readiness probe.' },
  { q: '<code>kubectl apply</code> prints <code>deployment.apps/api configured</code>. What do you know now?', options: ['The new version is running', 'All pods are ready', 'The new desired state has been stored', 'The image has been pulled'], answer: 2, explain: 'The work begins after that answer. Use kubectl rollout status to wait for the result.' },
  { q: 'What happens to images built with <code>docker build</code> in a cluster whose nodes use containerd?', options: ['They have to be converted first', 'They run unchanged, because the format is standardised', 'They run only with an additional Docker Engine', 'They run, but without layers'], answer: 1, explain: 'Docker and containerd both work with OCI images. The build tool and the runtime are independent.' },
]" />

## Key takeaways

- The API server stores the desired state, and controllers, scheduler and kubelets each close one gap.
- **Pod** = containers that live together. **Deployment** = keep N pods and update them. **Service** = a stable
  name for the ready ones.
- Objects find each other through **labels**. Check selectors first when nothing answers.
- `HEALTHCHECK` and `depends_on` have no counterpart: define probes and make apps retry.
- `kubectl apply` delivers a wish. `kubectl rollout status` tells you whether it came true.
- For debugging: `get pods`, `describe` (Events!), `logs --previous`.
