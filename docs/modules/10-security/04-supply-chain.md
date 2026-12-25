# Scanning, SBOMs, provenance & signing

> After this lesson you can pin and scan what you build on, decide which findings matter, and attach proof to your
> images of what is in them and who built them.

## Why it matters

On 19 March 2026 many pipelines ran a security scan, as on every day. This time the scanner itself was the problem. Attackers with stolen
credentials had published a malicious release of Trivy (0.69.4) and moved nearly all version tags of its GitHub Action to their own code. Whoever used
`trivy-action@0.x` by tag ran a program that searched the build machine for secrets. Workflows that had pinned the
action to a commit hash were not affected by the moved tags.

The application code of those teams was fine. What failed was the trust in a *name*. An image consists mostly of things that others wrote: a base system,
a runtime, packages, build tools. The **supply chain** is the way they take to you, and this lesson is about checking it.

## Four questions about an image

| Question | Tool |
| --- | --- |
| Is it really what I meant? | Exact names, digests |
| Does it have known vulnerabilities? | Scanner |
| What is in it? | SBOM |
| Who built it, from which source? | Provenance and signature |

## Names and digests

**Typosquatting** is the simplest attack: somebody publishes an image or package whose name looks like a famous one and waits for typing
errors. On Docker Hub, look for the badge *Docker Official Image* or *Verified Publisher*. Avoid images whose Dockerfile you cannot find.

Even a correct name can point to something else tomorrow, since tags move. A **digest** does not:

```dockerfile
FROM node:24-alpine@sha256:<64 hex characters>
```

The tag in front of it is only a comment for humans; the digest decides. You find it with `docker buildx imagetools inspect node:24-alpine`. The same applies to GitHub Actions: `uses: some/action@<commit hash>`.

Pinning has a price. A pinned base gets no patches by itself, so a pin without a process for updates makes you *less* secure over time. Let a bot such as Renovate or Dependabot open a
pull request when the digest changes. Your tests then decide, and you get updates that are both controlled and quick.

::: tip 🌉 Bridge
A digest is the entry in your lockfile. `package.json` says `^4.18.0`, the lockfile says exactly which bytes. The update bot is `npm update` with a pull request.
:::

## Scanning

A scanner lists the packages in an image and compares them with databases of known vulnerabilities (CVEs). Three common tools:

```bash
docker scout cves my-app:1.4.2 --only-severity critical,high --only-fixed
trivy image --severity HIGH,CRITICAL --ignore-unfixed my-app:1.4.2
grype my-app:1.4.2 --only-fixed
```

Docker Scout comes with Docker Desktop. Its `docker scout recommendations` also suggests a better base image. Trivy finds misconfigurations and secrets as well. Any of them is fine. More
important than the choice is what you do with the result.

### Triage: a list is not a plan

The first scan of a Debian-based image often shows over a hundred findings. Trying to fix all of them is as useless as ignoring all. Sort them:

1. **Is there a fix?** If not, note it and go on. `--ignore-unfixed` hides these.
2. **Is it exploited?** The CISA KEV catalogue lists vulnerabilities that are used in real attacks. These come first.
3. **Is it reachable?** A bug in `tar` hardly matters in a web server that never calls it. A bug in the HTTP parser does.
4. **Where does it come from?** From the base image: rebuild on a new one. From your dependencies: update them. From a tool you do not need: remove it.

The severity (CVSS) measures how bad a bug *can* be, not how bad it is *for you*. An accepted finding belongs in a file with a reason and an expiry date, for example `.trivyignore.yaml`. The formal way
is a VEX document: a machine-readable statement such as "not affected, the code is never called".

The most effective action is usually the simplest: **a smaller base**. What is not in the image has no CVEs. Look at slim, Alpine or distroless variants
([module 06](/modules/06-production-dockerfiles/02-base-images)), or at hardened images that somebody rebuilds daily, such as Docker Hardened Images (free since December 2025) or those of Chainguard.

And scan more than once. An image does not change, but the list of known vulnerabilities does. Scan each day what is *running*, not only what is being built.

## SBOM and provenance

An **SBOM** (software bill of materials) is a list of everything in the image, with versions. Its value shows on the day of the next Log4Shell. "Where do we use version
2.14 of this library?" becomes a search instead of a week of work.

**Provenance** describes the build: which source commit, which builder, which parameters. It answers "does this image really come from our repository?".

BuildKit creates both and stores them next to the image:

```bash
docker buildx build --sbom=true --provenance=mode=max -t ghcr.io/acme/api:1.4.2 --push .
```

By default BuildKit adds a minimal provenance (`mode=min`) and no SBOM. `mode=max` contains more, including the values of build arguments, which is one more reason to keep secrets out of
them. The attestations are entries in the image index, those with the platform `unknown/unknown` you saw in [module 09](/modules/09-internals/03-overlayfs-and-oci). The classic image store cannot
hold them locally, so push directly or use the containerd store.

Read them again:

```bash
docker buildx imagetools inspect ghcr.io/acme/api:1.4.2 --format "{{json .SBOM}}"
docker buildx imagetools inspect ghcr.io/acme/api:1.4.2 --format "{{json .Provenance}}"
```

An attestation alone is only a claim. Whoever can push to the registry can also push a false one. It becomes evidence through a signature.

## Signing with cosign

A signature connects an image digest to an identity. In the past this required a private key, which had to be stored, protected and rotated. **Keyless** signing with
Sigstore's `cosign` avoids the key:

1. The CI job gets an **OIDC token** from its platform: "I am the workflow `release.yml` in `acme/api`".
2. Sigstore's certificate authority (Fulcio) checks it and issues a certificate that is valid for about ten minutes.
3. `cosign` signs the digest with a temporary key, writes the event to a public log (Rekor) and throws the key away.

In the pipeline, with the permission `id-token: write`:

```bash
cosign sign --yes ghcr.io/acme/api@sha256:<digest>
```

And whoever wants to run the image verifies **who** signed:

```bash
cosign verify ghcr.io/acme/api@sha256:<digest> \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity https://github.com/acme/api/.github/workflows/release.yml@refs/tags/v1.4.2
```

Two details matter. Sign the digest and never a tag, because a tag could move between building and signing. And always check the identity. "There is a valid signature" means nothing by itself, since anyone can sign
anything with their *own* identity. Also note that the log is public: the names of the repository and workflow become visible.

A signature says who built an image. It does not say that the image is good. The Trivy case is a reminder: with a stolen identity, a malicious release can look official. So keep the other layers.

## Enforcing it

A check that nobody must pass is a decoration. There are two places for enforcement:

- **In CI (gate).** The build fails on fixable critical findings. The order is build, scan, push, sign, so that only checked images get a signature.
- **At deployment (admission).** In Kubernetes, an admission controller such as Kyverno or the Sigstore policy controller refuses images that are not signed by your
  workflow. On a single server, let the deployment script run `cosign verify` before `docker compose pull`.

A gate that is good enough for most teams:

```bash
docker buildx build --load -t api:ci .
trivy image --exit-code 1 --severity CRITICAL --ignore-unfixed api:ci
```

Start with this threshold, only critical and only fixable. A gate that is red every day gets switched off within a month. Tighten it once it is quiet.

And treat the pipeline as production. It has write access to your registry, and an attacker likes it more than your web server. Give jobs minimal permissions, pin third-party actions to commit
hashes, and do not give secrets to jobs that build pull requests from strangers.

### What to do first

| Effort | Measure |
| --- | --- |
| An hour | Official or verified bases, smaller variants, a rebuild every week |
| A day | Digest pins with an update bot, scan in CI with a modest threshold |
| A week | SBOM and provenance for each release, daily scan of what is running |
| Later | Signatures with verification at deployment |

Signing without anybody verifying is the most common way to spend effort for nothing. Take the last step only when you will do both halves.

## ▶ Walkthrough

<SequencePlayer
  title="A release you can verify"
  :actors="[
    { id: 'ci', label: 'CI job', icon: '⚙️' },
    { id: 'scanner', label: 'scanner', icon: '🔍' },
    { id: 'registry', label: 'registry', icon: '📚' },
    { id: 'sigstore', label: 'Sigstore', icon: '✍️' },
    { id: 'server', label: 'server', icon: '🖥️' },
  ]"
  :steps="[
    { from: 'ci', to: 'registry', label: 'pull base by digest', say: 'The build starts from a base image that is pinned by digest. A moved tag has no effect.' },
    { from: 'ci', to: 'scanner', label: 'scan the new image', say: 'The image is built and scanned before anybody else can see it.' },
    { from: 'scanner', to: 'ci', label: 'no fixable criticals', kind: 'res', say: 'The gate is modest but strict. A critical finding with an available fix would stop the pipeline here.' },
    { from: 'ci', to: 'registry', label: 'push image, SBOM, provenance', say: 'The image goes to the registry together with a list of its contents and a description of the build.' },
    { from: 'ci', to: 'sigstore', label: 'OIDC token: I am release.yml', say: 'For signing, the job proves its identity with a short-lived token. There is no key to steal.' },
    { from: 'sigstore', to: 'ci', label: 'certificate for ten minutes', kind: 'res', say: 'The certificate names the workflow. The signature is also recorded in a public log.' },
    { from: 'ci', to: 'registry', label: 'signature for the digest', say: 'The signature is stored beside the image and refers to its digest and not to a tag.' },
    { from: 'server', to: 'registry', label: 'verify signature and identity', say: 'Before deploying, the server checks that the signature is valid and that the expected workflow made it.' },
    { from: 'registry', to: 'server', label: 'pull by digest', kind: 'res', say: 'Only then is exactly this digest pulled and started.' },
    { from: 'scanner', to: 'server', label: 'daily scan of running images', kind: 'event', say: 'The image does not change, but knowledge about it does. A daily scan finds what became known after the release.' },
  ]"
/>

## Common pitfalls

::: warning Pinning a digest and never touching it again
You keep the vulnerabilities of that day for ever. A pin needs an update bot, or at least a date in the calendar.
:::

::: warning Verifying a signature without an identity
Always give `--certificate-identity` and `--certificate-oidc-issuer`. Do not use a pattern that matches everything to make an error go away.
:::

::: warning Giving the scanner your Docker socket
Many instructions mount `/var/run/docker.sock` into the scanner container. After this module you know what that means. Let the scanner read from the registry, or from an archive made by `docker save`.
:::

::: warning Counting CVEs as a measure of security
Zero findings can mean that the scanner did not recognise the packages, for example a binary that was copied by hand. Compare it with the SBOM and with common sense.
:::

## Quiz

<Quiz :questions="[
  { q: 'What does <code>FROM node:24-alpine@sha256:...</code> guarantee?', options: ['The image has no known vulnerabilities', 'The same bytes in every build', 'The newest patch release of Node 24', 'That Docker has signed the image'], answer: 1, explain: 'The digest is a hash of the content. It says nothing about quality, and new patches arrive only when you change the pin.' },
  { q: 'A scan shows 140 findings. What do you do first?', options: ['Accept all of them, scanners exaggerate', 'Sort by CVSS and work from the top', 'Switch to another scanner', 'Filter for fixable ones and check what is exploited or reachable'], answer: 3, explain: 'Most findings have no fix or concern code you never run. A newer or smaller base image often removes many of the others.' },
  { q: 'What does an SBOM help with most?', options: ['Finding quickly where an affected library is in use', 'Making the image smaller', 'Proving who built the image', 'Blocking attacks at runtime'], answer: 0, explain: 'It is a list of contents. Who built the image is the subject of provenance and signature.' },
  { q: 'Why must <code>cosign verify</code> be given an identity?', options: ['To decrypt the image', 'To log in to the registry', 'Because anyone can create a valid signature with their own identity', 'Because the certificate expires after ten minutes'], answer: 2, explain: 'The question is not whether somebody signed, but whether the workflow you trust signed.' },
  { q: 'Your team signs all images, but nothing checks the signatures. What is the effect?', options: ['Tampered images are rejected by the registry', 'Docker refuses unsigned images from now on', 'The scanner trusts signed images', 'Practically none'], answer: 3, explain: 'A signature protects only where it is verified, in a deployment script or an admission controller.' },
]" />

## Key takeaways

- Names and tags are promises, digests are facts. Pin them, with a bot for updates.
- Scan in CI and scan daily what is running. Triage by fix, exploitation and reachability.
- A small, regularly rebuilt base removes more findings than any triage.
- `--sbom=true` and `--provenance=mode=max` record what is in an image and how it was built.
- Keyless signing binds a digest to a workflow. It is worth something only if the identity is verified before deployment.
- The pipeline is part of the supply chain: minimal permissions, pinned actions, no long-lived keys.
