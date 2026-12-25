# SPEC — Module 10: Container Security

Parent: [../../../SPEC.md](../../../SPEC.md) · Authoring rules: [../../SPEC.md](../../SPEC.md) ·
Lab: `labs/10-security`

Defensive education: explain how escapes happen through misconfiguration and shared kernels, so that readers can
prevent them. No exploit code, no step-by-step for CVEs.

## Objectives
- Reason about attackers, entry points and blast radius instead of collecting flags.
- Run any service with least privilege, and know which breakage to expect from each restriction.
- Deliver, store and rotate secrets without leaving copies behind.
- Know what is in an image, who built it, and which findings matter.

## Lessons
| File | Must cover | Walkthrough |
| --- | --- | --- |
| `01-threat-model.md` | Assets, attacker positions; shared kernel; docker.sock, docker group, `--privileged`, host mounts; kernel and runc CVEs in general; defence in depth | From app bug to host, and where it stops |
| `02-least-privilege.md` | `USER`, `read_only` + tmpfs, `cap_drop`, `no-new-privileges`, seccomp, AppArmor/SELinux, rootless, userns-remap, limits, networks, socket proxy | An intruder meets each layer |
| `03-secrets.md` | Leak paths of env; `/run/secrets`; Compose secrets; `*_FILE`; build secrets recap; managers; rotation; leaked layer = rotate | A secret from file to app |
| `04-supply-chain.md` | Typosquats, digest pins, scanners, triage, SBOM and provenance, cosign keyless, admission, hardened bases, updates, CI gate | A verified release |

## Lab — `labs/10-security`
`compose.insecure.yaml` → `compose.yaml`, judged by `audit.mjs`. A deliberate file-reading bug stands in for a
compromised app. Trivy is optional (large image and database).

## Acceptance
- [ ] `node check.mjs` passes and leaves no `dc10-check-*` resources.
- [ ] The insecure stack listens on loopback only, is not privileged, and is never started by the check.
- [ ] The text says honestly what a measure does *not* prevent.
