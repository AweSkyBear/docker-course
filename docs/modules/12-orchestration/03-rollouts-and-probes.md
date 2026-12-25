# Probes, rollouts & configuration

> After this lesson you can release a new version without dropping requests, choose the right probe for each
> question, undo a bad release, and supply configuration, secrets and resources to your pods.

## Why it matters

You deploy at 11:00. The manifest is accepted, the pods restart, and for forty seconds a third of all users see
errors. Afterwards everything is green. "That's just the deployment", somebody says, and from then on the team
deploys at night.

It does not have to be that way. Kubernetes can replace pods without a single failed request, but it needs
information that only you have: When is a pod ready? When is it beyond repair? How long does it need to finish
its work? This lesson is about giving those answers, and about the traps when they are wrong.

## Three probes, three questions

A **probe** is a check that the kubelet runs regularly against your container: an HTTP request, a TCP
connection, a gRPC call or a command.

| Probe | The question | If it fails |
| --- | --- | --- |
| **Readiness** | Should this pod get traffic *right now*? | Removed from the Service; **not** restarted |
| **Liveness** | Is this process beyond repair? | The container is **restarted** |
| **Startup** | Has it finished starting? | The other two wait; after too many failures, a restart |

```yaml
readinessProbe:
  httpGet: { path: /readyz, port: http }
  periodSeconds: 5
  failureThreshold: 2
livenessProbe:
  httpGet: { path: /livez, port: http }
  periodSeconds: 10
  failureThreshold: 3
startupProbe:                 # for slow starters: up to 30 x 5 = 150 seconds
  httpGet: { path: /livez, port: http }
  periodSeconds: 5
  failureThreshold: 30
```

The defaults are a period of 10 seconds, a timeout of **1 second** and 3 failures.

What belongs behind these endpoints?

- `/readyz` may check what the pod needs in order to answer: configuration loaded, caches warm, connection pool
  established.
- `/livez` checks **only the process itself**. A constant "200 OK" is a good liveness check, because it proves that
  the event loop is still turning.

The most damaging mistake is a liveness probe that queries the database. The database hiccups for a minute, all
probes fail, Kubernetes restarts *every* pod at the same time, and all of them storm the recovering database with
new connections. A brief fault has become an outage. If you are unsure, start with a readiness probe only.

## Rolling updates

If you change the pod template, for example the image, the Deployment starts a **rolling update**. Two numbers
control it:

- `maxSurge`: how many pods may exist **in addition** to `replicas`?
- `maxUnavailable`: how many may be **missing**?

Both default to 25%. For small numbers of replicas be explicit:

```yaml
spec:
  replicas: 3
  progressDeadlineSeconds: 120
  strategy:
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 0
```

This reads: "Start one new pod. When it is *ready*, remove one old pod. Repeat." There are never fewer than three
ready pods, at the price of room for a fourth.

```bash
kubectl set image deployment/api api=ghcr.io/acme/api:1.5.0   # or change the file and apply
kubectl rollout status deployment/api --timeout=180s
```

`rollout status` waits and returns an error code on failure, which makes it the right last step in a pipeline.

**The readiness probe is the safety catch.** If the new version never becomes ready, the update stops after the
first pod. The old ones continue to serve. After `progressDeadlineSeconds` (600 by default) the Deployment is
marked as failed. Kubernetes does *not* roll back on its own. You do that:

```bash
kubectl rollout undo deployment/api
kubectl rollout history deployment/api
```

`undo` is fast, because the old ReplicaSet still exists and only has to be scaled up. Then correct the file in Git
too, otherwise the next `apply` brings the bad version back.

During an update both versions run at the same time. API changes and database migrations therefore must be
compatible with the previous version: first add a column, then use it, and remove the old one in a later release.

## Shutting down: the race nobody tells you about

What happens when an old pod is removed? Two things start **at the same time**:

1. The kubelet begins to stop the container: `preStop` hook, then SIGTERM, and SIGKILL after the grace period
   (`terminationGracePeriodSeconds`, 30 by default).
2. The pod is taken out of the Service, and every node, proxy and ingress controller has to learn about it.

The second path takes a moment. If your app closes its port immediately on SIGTERM, some requests still arrive at
a closed door. Those are the errors at 11:00.

The remedy looks odd, but is correct: **keep serving for a few seconds**, then shut down.

```yaml
lifecycle:
  preStop:
    sleep:
      seconds: 5
terminationGracePeriodSeconds: 30     # at pod level: must cover sleep + remaining requests
```

After the pause, SIGTERM arrives, and your app does what you built in
[module 6](/modules/06-production-dockerfiles/03-signals-and-health): accept nothing new, finish open requests, exit.
So the complete recipe for updates without errors is: readiness probe + `preStop` pause + SIGTERM handling + at
least two replicas.

::: tip 🌉 Bridge
Think of a shop changing its till. You open the new till, wait until it really works, put up the "closed" sign at
the old one, and *still serve the people already in the queue*. A rolling update is exactly that, automated.
:::

## Requests, limits and who gets evicted

```yaml
resources:
  requests: { cpu: 100m, memory: 128Mi }
  limits: { memory: 256Mi }
```

- **Requests** are a reservation. The scheduler places a pod only on a node that still has this much *unreserved*,
  no matter how much is really in use.
- **Limits** are the cgroup limits from
  [module 11](/modules/11-operations/02-limits-and-metrics): too much memory means a kill, too much CPU means
  throttling. `100m` is a tenth of a core.

From the two, Kubernetes derives a **QoS class**, which influences who has to go first when a node runs out of
memory:

| Class | Condition | Under memory pressure |
| --- | --- | --- |
| `Guaranteed` | Requests = limits for CPU and memory, in all containers | Evicted last |
| `Burstable` | Some requests or limits set | In between, depending on usage over the request |
| `BestEffort` | Nothing set | Evicted first |

A good start: always set a memory request and a memory limit (not far apart) and a CPU request. Many teams omit the
CPU limit for services that answer users, because throttling hurts them more than it helps others.

## Configuration: ConfigMap and Secret

The same image should run in every environment, so configuration comes from outside.

```yaml
apiVersion: v1
kind: ConfigMap
metadata: { name: api-config }
data:
  LOG_LEVEL: info
---
apiVersion: v1
kind: Secret
metadata: { name: api-secret }
stringData:
  DATABASE_PASSWORD: not-a-real-password
```

In the container you use them as variables (`envFrom` with `configMapRef` and `secretRef`) or as files through a
volume.

**Base64 is not encryption.** A Secret *looks* scrambled in `kubectl get secret -o yaml`, but anyone can read it:

```bash
kubectl get secret api-secret -o jsonpath='{.data.DATABASE_PASSWORD}' | base64 -d
```

By default, Secrets are stored unencrypted in etcd. What makes them different from ConfigMaps is that you can
control access separately, and that tools treat them with more care. So: restrict who may read them (RBAC),
enable encryption at rest, never commit a Secret manifest to Git in plain text, and preferably fetch the values
from a real secret store (External Secrets Operator, Sealed Secrets, your cloud's service).

**A changed ConfigMap does not restart pods.** Environment variables are read once, at startup. After a change you
need `kubectl rollout restart deployment/api`, or a hash of the configuration in the name of the ConfigMap, which
Kustomize generates for you.

## Scaling automatically

A **HorizontalPodAutoscaler** (HPA) is one more loop. It compares a metric with a target value and adjusts
`replicas`:

```bash
kubectl autoscale deployment api --min=2 --max=10 --cpu=70%
```

The percentage relates to the CPU **request**. Without a request, the HPA cannot calculate anything. The metrics
come from the `metrics-server` add-on. If an HPA is active, remove `replicas` from the manifest, or each `apply` will
overwrite its decision. More pods only help if the bottleneck is in the pod. If the database is at its limit,
scaling out makes things worse.

## Data: PVC and StatefulSet

A pod's filesystem is as ephemeral as a container's. For lasting data a pod requests storage with a
**PersistentVolumeClaim** (PVC): "10 GB, writable by one node". The cluster provides a suitable disk and attaches it
wherever the pod runs.

A **StatefulSet** is the counterpart of a Deployment for databases and similar systems. Its pods have fixed names
(`db-0`, `db-1`), each has its own PVC, and they start and stop in order.

That gives you stable disks. It does not give you replication, failover or backups for your database. Those need an
**operator** (such as CloudNativePG for Postgres) and somebody who understands it. If you can use a managed
database, do so, above all at the beginning.

## ▶ Walkthrough

<SequencePlayer
  title="A bad release that no user notices"
  :actors="[
    { id: 'you', label: 'You / CI', icon: '🧑‍💻' },
    { id: 'dep', label: 'Deployment', icon: '🔁' },
    { id: 'old', label: 'v2 pods', icon: '🟢' },
    { id: 'new', label: 'v3 pod', icon: '🟠' },
    { id: 'svc', label: 'Service', icon: '🚪' },
  ]"
  :steps="[
    { from: 'svc', to: 'old', label: 'traffic to 3 ready pods', say: 'Three pods with version 2 are ready and share the traffic. maxSurge is one and maxUnavailable is zero.' },
    { from: 'you', to: 'dep', label: 'set image v3', say: 'You release version 3. A mistake in the configuration keeps it from ever becoming ready, but nobody knows that yet.' },
    { from: 'dep', to: 'new', label: 'create 1 extra pod', say: 'The Deployment creates a new ReplicaSet and starts one additional pod.' },
    { from: 'new', to: 'dep', label: 'readiness: 503', kind: 'error', say: 'The process runs, but the readiness probe fails. The pod gets no traffic.' },
    { from: 'dep', to: 'dep', label: 'may not remove a v2 pod', kind: 'self', say: 'Because maxUnavailable is zero, no old pod may go until the new one is ready. The update stands still.' },
    { from: 'svc', to: 'old', label: 'still 3 ready pods', say: 'Users continue to be served by version 2. They notice nothing.' },
    { from: 'dep', to: 'you', label: 'progress deadline exceeded', kind: 'error', say: 'After the deadline, rollout status returns an error and the pipeline turns red.' },
    { from: 'you', to: 'dep', label: 'rollout undo', say: 'You go back to the previous template.' },
    { from: 'dep', to: 'new', label: 'delete v3 pod', say: 'The Deployment removes the one bad pod. The three pods with version 2 were never touched.' },
    { label: 'No failed request', over: ['old', 'svc'], say: 'The readiness probe turned a broken release into a red pipeline instead of an outage.' },
  ]"
/>

## Common pitfalls

::: warning Liveness checks that include dependencies
A failing database then restarts all your pods and makes recovery harder. Liveness covers the process itself, nothing
else.
:::

::: warning A liveness probe that is stricter than the startup time
An app that needs 60 seconds and gets restarted after 30 will never run. The status is `CrashLoopBackOff`, although
the code is fine. Use a startup probe.
:::

::: warning No requests, or invented ones
Without requests the scheduler overloads nodes. With requests that are ten times too high, you pay for idle servers.
Measure, then set them, and check again after a few weeks.
:::

::: warning Undo without correcting Git
`rollout undo` changes the cluster only. The next `kubectl apply` or the GitOps controller restores the broken version.
:::

## Quiz

<Quiz :questions="[
  { q: 'A pod is overloaded for a moment and should not receive new requests, but it will recover. Which probe expresses that?', options: ['Startup', 'Liveness', 'Readiness', 'None, this needs an HPA'], answer: 2, explain: 'A failing readiness probe takes the pod out of the Service and puts it back later. Liveness would restart it and lose its work.' },
  { q: 'With <code>replicas: 3, maxSurge: 1, maxUnavailable: 0</code>, how many pods exist at most, and how many are ready at least?', options: ['4 and 3', '3 and 2', '6 and 3', '4 and 2'], answer: 0, explain: 'One extra pod is allowed and none may be missing. So there are up to four pods, of which at least three are ready.' },
  { q: 'Why does a <code>preStop</code> pause of a few seconds prevent errors?', options: ['It gives the image time to download', 'It delays the start of the new pod', 'It extends the liveness timeout', 'It keeps the old pod serving until everybody knows that it is leaving'], answer: 3, explain: 'Removal from the Service and the stop of the container start at the same time. The pause bridges the delay until all proxies have been updated.' },
  { q: 'You change a ConfigMap that is used through <code>envFrom</code>. When does the app see the new value?', options: ['Immediately', 'After its pods have been recreated', 'After 60 seconds', 'Never, ConfigMaps cannot be changed'], answer: 1, explain: 'Environment variables are set when a container starts. Trigger a restart, for example with kubectl rollout restart.' },
  { q: 'What protects the value in a Kubernetes Secret by default?', options: ['Strong encryption with a cluster key', 'The base64 encoding', 'Access control only, base64 is readable by anyone', 'It is deleted after the first read'], answer: 2, explain: 'Base64 is a notation, not a protection. Limit who may read Secrets, and enable encryption at rest.' },
]" />

## Key takeaways

- **Readiness** controls traffic, **liveness** restarts, **startup** protects slow starters. Keep liveness trivial.
- `maxSurge: 1` and `maxUnavailable: 0` replace pods without reducing capacity, and stop at a bad version.
- Updates without errors need a readiness probe, a `preStop` pause, SIGTERM handling and at least two replicas.
- `requests` are for the scheduler, `limits` are for the kernel. Set both for memory.
- Secrets are base64 encoded, **not encrypted**. Config changes need a restart of the pods.
- `kubectl rollout undo` brings you back in seconds. Then fix the source in Git.
