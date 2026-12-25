# SPEC — Module 04: Networking

Parent: [../../../SPEC.md](../../../SPEC.md) · Authoring rules: [../../SPEC.md](../../SPEC.md) ·
Lab: `labs/04-networking`

## Objectives
- Say which machine or container `localhost` refers to in any given command or config file.
- Publish exactly the ports that must be reachable, on the right interface.
- Connect containers by name on user-defined networks and separate the ones that should not talk.
- Put a reverse proxy in front of several services and diagnose a 502 from the proxy log.

## Lessons
| File | Must cover | Walkthrough |
| --- | --- | --- |
| `01-ports-and-localhost.md` | Network namespace; the localhost trap; binding `0.0.0.0` vs `127.0.0.1` inside a container; `-p` forms; loopback publishing; `host.docker.internal` and `--add-host ...:host-gateway`; published ports bypass ufw | A request through a published port, first refused, then answered |
| `02-networks-and-dns.md` | Default bridge vs user-defined; embedded DNS 127.0.0.11; aliases; connect/disconnect; isolation; `--internal`; host/none/macvlan overview; debugging with nslookup, wget, nc and `--network container:NAME` | Name lookup, connection, and a failed lookup from another network |
| `03-reverse-proxy.md` | Path routing in nginx; one published port; `X-Forwarded-*` and trust; TLS with Caddy; causes of 502/504; nginx caching upstream addresses after a recreate | One page load through the proxy to web and api |

## Lab — `labs/04-networking`
Four containers with plain `docker` commands: `proxy` (nginx, the only published port), `web`, `api`,
and a Redis `store` that stands in for a database. Two networks: `frontend` (proxy, web, api) and an
internal `backend` (api, store). Learners prove the proxy cannot reach the store by name or by IP, then
solve two 502 puzzles: a proxy that points at its own loopback address, and an API that binds loopback.

## Acceptance
- [ ] `node check.mjs` exits 0 and leaves no `dc04-check-*` resources.
- [ ] No service except the proxy publishes a host port.
- [ ] Both puzzles return 502 as shipped and 200 when fixed.
