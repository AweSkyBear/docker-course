# SPEC — Module 12: Orchestration & Kubernetes

Parent: [../../../SPEC.md](../../../SPEC.md) · Authoring rules: [../../SPEC.md](../../SPEC.md) ·
Lab: `labs/12-orchestration`

## Objectives
- Explain which problems an orchestrator solves, and recognise when a team does not have them.
- Read and write basic Kubernetes manifests, starting from Compose knowledge.
- Ship a new version without downtime, and undo a bad one.
- Choose between one VM, a PaaS, managed Kubernetes and the alternatives with reasons.

## Lessons
| File | Must cover | Walkthrough |
| --- | --- | --- |
| `01-why-orchestrate.md` | Limits of one host; desired state and reconciliation; scheduling; self-healing; service discovery; Swarm in a page (init, service, stack) and its status | The reconciliation loop after a node failure |
| `02-kubernetes-core.md` | Cluster anatomy; pod, ReplicaSet, Deployment, Service, Ingress / Gateway API, namespace, labels; translation table from Compose; `kubectl` essentials; manifests | From `kubectl apply` to a running pod |
| `03-rollouts-and-probes.md` | `maxSurge` / `maxUnavailable`; readiness, liveness, startup; termination and the endpoint race; requests, limits, QoS; ConfigMap and Secret; rollback; HPA; PVC and StatefulSet overview | A rolling update that gets stuck and is undone |
| `04-choosing-a-platform.md` | One VM with Compose, PaaS / serverless containers, managed Kubernetes, Swarm, Nomad; decision table; cost of operations; migration path; Kompose, Helm, Kustomize | One image, three platforms |

## Lab
k3s (`rancher/k3s:v1.37.4-k3s1`) as a privileged Compose service. Three locally built images (v1, v2, broken v3)
are imported with `docker save -o` and `ctr images import`, then deployed with 3 replicas, a NodePort Service
and probes. Scale, delete a pod, roll out v2, get stuck on v3, undo. `check.mjs` runs all of it in a separate
throwaway cluster and prints diagnostics on failure.

## Acceptance
- [ ] Every Kubernetes object is introduced through something the learner knows from Docker or Compose.
- [ ] The module says clearly when Kubernetes is the wrong choice.
- [ ] `node check.mjs` passes and removes everything except the k3s image.
