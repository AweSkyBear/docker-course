# Compose, PaaS or Kubernetes?

> After this lesson you can choose a platform for your containers based on your requirements and your team, name
> the hidden costs of each option, and plan a path that keeps later changes cheap.

## Why it matters

Two teams, two regrets. The first has four developers and one product. They began with Kubernetes "to be ready for
growth". Eighteen months later one of them spends half their time on cluster upgrades, certificates and Helm
charts, and the product has 300 users. The second team ran everything on one server until it failed on the day of a
trade fair, and it turned out that only one former employee knew how it had been set up.

Neither made a technical mistake. They answered the wrong question. "Which platform is the best?" has no answer.
"Which platform fits our requirements, and who will operate it on a bad day?" has one, and usually quickly.

## Five questions first

1. **How much downtime is acceptable?** Ten minutes per month, or an hour once a year, or practically none? Put a
   price on it, if you can.
2. **Who operates it?** Not who installs it. Who applies security updates in month 14, and who reacts at night?
3. **How many services and teams?** Three services of one team need something different from eighty services of
   twelve teams.
4. **How does the load behave?** Even, growing steadily, or zero at night and a hundredfold in the morning?
5. **What constraints exist?** Data location, certifications, own hardware, GPUs, an existing cloud contract.

The second question decides most cases.

## The options

### One VM with Compose

A server, Docker Engine, a Compose file, a reverse proxy with TLS and the discipline from
[module 11](/modules/11-operations/04-reliability-and-disk).

*Good:* cheap, transparent, and one person can understand all of it. A modern VM with 4 to 8 cores serves far more
traffic than most applications will ever have. *Bad:* the host is a single point of failure, deployments have a short
gap, and you do all maintenance yourself.

It is the right choice for internal tools, small products and anything where "rebuilt from backup in 30 minutes" is
acceptable. Actually test those 30 minutes.

### PaaS and serverless containers

You hand over an image, and the platform runs it. This includes Google Cloud Run, AWS ECS with Fargate, Azure
Container Apps, Fly.io, Render, Railway and others. They differ in details, but the idea is the same: no servers for
you to maintain, with TLS, rolling updates, logs and scaling included.

*Good:* the best ratio of result to effort for small and medium teams. Some scale down to zero, so you pay almost
nothing without traffic. *Bad:* a higher price per CPU hour, limits on what is possible (long-running background jobs,
special protocols, privileged containers), cold starts when scaling from zero, and a certain dependency on the
provider. As your image is portable, that dependency is mostly in the configuration around it.

### Managed Kubernetes

GKE, EKS, AKS and many smaller providers operate the control plane. You take care of everything that runs on it.

*Good:* the largest ecosystem, one common interface across clouds, and strong tools for many teams: namespaces,
permissions, policies, autoscaling. *Bad:* "managed" covers less than one hopes. The following generally remain with
you: upgrades of nodes and add-ons several times a year (each minor version is supported for around 14 months),
ingress, certificates, monitoring, network policies, cost control and the training of your colleagues.

Operating Kubernetes yourself on your own servers adds the control plane, etcd backups, storage and load balancing.
Do that only if you have a team for it. Lightweight distributions such as k3s reduce the effort, not the
responsibility.

### Swarm and Nomad

**Swarm** ([lesson 1](/modules/12-orchestration/01-why-orchestrate)) is the smallest step up from Compose. It suits a
handful of servers and one team, if you accept a small ecosystem.

**Nomad** by HashiCorp is a leaner orchestrator than Kubernetes that also schedules plain binaries and virtual machines.
It is a single program and pleasant to operate. Its community is smaller, and since 2023 its licence (BSL) is no longer
an open-source one, which some companies rule out.

## Decision table

| | VM + Compose | PaaS / serverless | Managed Kubernetes | Swarm | Nomad |
| --- | --- | --- | --- | --- | --- |
| Host failure | Manual recovery | Handled for you | Automatic | Automatic | Automatic |
| Updates without a gap | Do it yourself | Included | Included | Included | Included |
| Autoscaling | No | Included | Yes, needs setup | No | With an add-on |
| Your operating effort | Low to medium | **Very low** | High | Medium | Medium |
| Knowledge required | Docker, Linux | Docker | Docker, Linux, networks, Kubernetes | Docker, Linux | Docker, Linux, Nomad |
| Monthly base cost | Very low | Low, rises with load | Medium to high | Low | Low |
| Fits | 1 to 10 services | 1 to 30 services | Many services **and** teams | A few servers | Mixed workloads |

And as rules of thumb:

- One team, one product, short outages are tolerable: **VM with Compose**.
- One team, outages are expensive or nobody wants to maintain servers: **PaaS**.
- Several teams, many services, and people whose job is the platform: **managed Kubernetes**.
- Your company already runs a good Kubernetes platform: **use it**, even for a small service.

::: tip 🌉 Bridge
It is the same decision as between SQLite, a managed Postgres and your own distributed database. The most powerful
option is not the most professional one. The professional choice is the simplest that meets the requirements,
together with a plan for when they change.
:::

## What it really costs

The invoice from the provider is the smaller part. Compare with the *work*:

| Activity | VM | PaaS | Managed Kubernetes |
| --- | --- | --- | --- |
| Operating system and engine patches | You | Provider | Shared |
| Platform upgrades | Rare | Provider | Several times a year |
| TLS, ingress, DNS | Set up once | Included | Set up and maintain |
| Monitoring and logs | Set up once | Basics included | Set up and maintain |
| Training new colleagues | Days | Hours | Weeks |

A realistic assumption for a small company: a production Kubernetes cluster needs a considerable part of an
engineer's time, continuously, and at least two people who know their way around. If those people do not exist, the
cluster is not free. It is uninsured.

Always include the **data** in the comparison. Whatever you choose for the containers, a managed database removes
the hardest part of operations: backups, failover and upgrades.

## A migration path

You do not have to decide forever. The effort of a later move depends mainly on the *application*. These properties
make it portable, and you have practised them all:

- [ ] Configuration comes from environment variables.
- [ ] Logs go to stdout.
- [ ] State lives in a database, a cache or object storage, not in the container.
- [ ] `SIGTERM` is handled, and health endpoints exist.
- [ ] Images are built in CI, tagged uniquely and stored in a registry.
- [ ] The app tolerates it when a dependency is briefly missing.

With these six in place, moving from a VM to a PaaS is often a matter of days. Without them, no platform will help.

A typical path is **Compose on a VM → managed database → PaaS → Kubernetes**, and most products can stop at any
point along it. Good reasons for the next step are measurable: the outages cost more than the platform, deployments
block several teams, or the load exceeds one machine. "Everybody is using it" is not on the list.

### Tools for the step to Kubernetes

- **Kompose** converts a Compose file into Kubernetes manifests: `kompose convert`. The result is a starting point.
  Probes, requests, Secrets and a sensible exposure to the outside are left for you.
- **Kustomize** is built into kubectl (`kubectl apply -k`). A common *base* is adjusted for each environment with
  small patches, without templates. A good default for your own applications.
- **Helm** is a package manager with templates and versions. You will use it to install other people's software
  (`helm install`). For your own services it pays off only when you distribute them or have many that are alike.
- **GitOps** tools such as Argo CD or Flux continuously reconcile the cluster with a Git repository. Again the same
  loop, one level higher.

For local development, Compose usually remains the most pleasant tool, even if production runs on Kubernetes. Both use
the same image, and that is what matters.

## ▶ Walkthrough

<SequencePlayer
  title="One image, three platforms"
  :actors="[
    { id: 'ci', label: 'CI', icon: '⚙️' },
    { id: 'reg', label: 'Registry', icon: '📦' },
    { id: 'vm', label: 'VM + Compose', icon: '🖥️' },
    { id: 'paas', label: 'PaaS', icon: '☁️' },
    { id: 'k8s', label: 'Kubernetes', icon: '☸️' },
  ]"
  :steps="[
    { from: 'ci', to: 'reg', label: 'push shop:1.4.2', say: 'The pipeline tests the application and pushes one image. Up to this point nothing depends on the platform.' },
    { from: 'vm', to: 'reg', label: 'compose pull, up -d --wait', say: 'Year one. A VM pulls the image and replaces the container. A gap of a few seconds is acceptable.' },
    { from: 'vm', to: 'vm', label: 'host fails, 40 min down', kind: 'error', say: 'Year two. The server fails and is rebuilt from Git and backups. It works, but by now the outage costs real money.' },
    { from: 'paas', to: 'reg', label: 'deploy shop:1.4.2', say: 'The team moves to a managed platform. The same image, the same variables, the same health endpoint. Only the way of deploying changes.' },
    { from: 'paas', to: 'paas', label: 'replace instances, scale', kind: 'self', say: 'Failover, updates without a gap and scaling are now the job of the provider. For many products the story ends here.' },
    { label: 'Later: 40 services, 6 teams', over: ['paas', 'k8s'], say: 'Years later there are forty services and six teams, with their own network rules and permissions. Now there are people whose job is the platform.' },
    { from: 'k8s', to: 'reg', label: 'apply: image shop:1.4.2', say: 'Kubernetes pulls exactly the same kind of image. Health endpoints become probes and environment variables become ConfigMaps and Secrets.' },
    { label: 'The image was the constant', over: ['ci', 'k8s'], say: 'The platform changed twice, but the application did not. Investing in a clean image is what keeps your options open.' },
  ]"
/>

## Common pitfalls

::: warning Choosing for the size you dream of
A platform for a hundred times the load costs you speed *today*. Choose for the next 12 to 18 months and keep the
application portable.
:::

::: warning Underestimating "managed"
Managed Kubernetes means a managed control plane. Everything above it, from ingress to alerts, is your
responsibility. Read the list of shared responsibilities before you sign.
:::

::: warning Beginning with the database
The database is the hardest thing to run in a cluster, so it should be the last to move there, if ever. Begin with a
stateless service.
:::

::: warning Nobody is responsible
Each option needs a name next to "updates" and next to "alarm at night". If you cannot fill in the names, choose the
option with fewer tasks.
:::

## Quiz

<Quiz :questions="[
  { q: 'Three developers, one web app with a database, 2,000 users, and nobody wants to maintain servers. What fits best?', options: ['Kubernetes on their own hardware', 'A PaaS plus a managed database', 'Managed Kubernetes with Helm', 'Nomad with three control nodes'], answer: 1, explain: 'It has the least operating effort, with failover and updates included. Nothing in the requirements needs a cluster of their own.' },
  { q: 'Which statement about managed Kubernetes is correct?', options: ['The provider maintains ingress, monitoring and your workloads', 'It never needs upgrades', 'It is always cheaper than a PaaS', 'The provider runs the control plane, most of the rest remains with you'], answer: 3, explain: 'Node upgrades, add-ons, certificates, observability and cost control usually stay your job. That is the effort teams underestimate.' },
  { q: 'What makes a later change of platform cheap?', options: ['A stateless app with configuration in variables, logs on stdout and images from CI', 'Choosing Kubernetes from the beginning', 'Avoiding health checks, because every platform defines them differently', 'Writing the server name into the image'], answer: 0, explain: 'These properties work the same way everywhere. The platform then only needs a different description of the same image.' },
  { q: 'What do you get from <code>kompose convert</code>?', options: ['A finished production deployment', 'An image for Kubernetes', 'Manifests as a starting point that you need to complete', 'A new cluster'], answer: 2, explain: 'Compose files do not contain information such as resource requests or readiness probes. You have to add it.' },
  { q: 'Which is the best reason to move from a VM to an orchestrated platform?', options: ['Competitors mention Kubernetes in job postings', 'The Compose file has more than 100 lines', 'Outages of the single host now cost more than operating the platform', 'Docker images do not run well on VMs'], answer: 2, explain: 'Compare costs with costs. The length of a file or fashion says nothing about your requirements.' },
]" />

## Key takeaways

- Start with the requirements: downtime, **operators**, number of teams, load, constraints.
- A VM with Compose is a legitimate production platform if recovery is tested.
- For small teams a **PaaS** usually offers the best ratio of result to effort.
- Kubernetes pays off with many services **and** teams, and with people who look after it.
- Use managed databases wherever possible, whatever you choose for the containers.
- A clean, stateless image keeps every door open. Move when measurable reasons appear.
