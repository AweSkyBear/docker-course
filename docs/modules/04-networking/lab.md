# Lab: wire up three containers

> Connect a proxy, a web page and an API by hand, hide a data store behind them, prove that it is
> hidden, and solve two different `502 Bad Gateway` puzzles.

## Goal

By the end of this lab you will have:

- four containers on **two networks**, with a **single published port**;
- proof, by name and by IP address, that the proxy cannot reach the store;
- diagnosed two 502 errors with the same symptom and different causes, using only the proxy's log and
  a few commands;
- seen why a recreated container can break a healthy proxy, and how to prevent it.

<LabLink lab="04-networking" :run="['docker build -t dc04-web web', 'docker build -t dc04-api api']" />

The target:

```text
        dc04-frontend                    dc04-backend (internal)
┌──────────────────────────┐     ┌──────────────────────────┐
│  proxy  ──►  web         │     │                  store   │
│    └──────►  api ────────┼─────┼──►  api  ──►      ▲      │
└──────────────────────────┘     └──────────────────────────┘
   host port 8084 ──► proxy:80
```

The store is a Redis server that stands in for a database. You will type every command yourself,
which is a bit tedious. That is on purpose: in the next module Compose does it for you, and you will
know what it does. In Windows PowerShell type `curl.exe`; elsewhere `curl` is enough. Identifiers and
IP addresses will differ on your machine.

## Step 1 · Build and create the networks

```bash
docker build -t dc04-web web
docker build -t dc04-api api
docker network create dc04-frontend
docker network create --internal dc04-backend
```

Read `api/server.mjs` while the images build. Find three things: the address it listens on, the name
under which it looks for the store, and what it answers if the store is missing.

## Step 2 · Start from the back

```bash
docker run -d --name dc04-store --network dc04-backend --network-alias store redis:7-alpine
docker run -d --name dc04-web --network dc04-frontend --network-alias web dc04-web
docker run -d --name dc04-api --network dc04-frontend --network-alias api dc04-api
docker network connect dc04-backend dc04-api
```

The aliases give each container a short name on the network, so the configuration files can say `api`
while the container has the longer name `dc04-api`. The last command gives the API its second
network card. Test the connection before you add anything else:

```bash
docker exec dc04-api wget -qO- http://127.0.0.1:3000/
```

```text
{"visits":1,"servedBy":"3f0c5a7be2d1"}
```

The API works and reaches the store. None of these containers has a port on your machine.

## Step 3 · Add the front door

```bash
docker run -d --name dc04-proxy --network dc04-frontend -p 8084:80 -v "${PWD}/proxy/default.conf:/etc/nginx/conf.d/default.conf:ro" nginx:alpine
curl.exe http://localhost:8084/api/
curl.exe http://localhost:8084/api/whoami
```

```text
{"visits":2,"servedBy":"3f0c5a7be2d1"}
{"socketAddress":"::ffff:172.18.0.4","host":"localhost:8084","forwardedFor":"172.18.0.1","forwardedProto":"http"}
```

`socketAddress` is the proxy, because the proxy opened the connection. `forwardedFor` is the caller as
the proxy saw it. Now open [http://localhost:8084](http://localhost:8084): the page comes from `web`,
and its script calls `/api/`. Look at the log to see both requests arrive at one place:

```bash
docker logs dc04-proxy
```

## Step 4 · Prove the isolation

Ask for the store by name, first from the API, then from the proxy:

```bash
docker exec dc04-api nc -zv -w 3 store 6379
docker exec dc04-proxy nslookup store
```

The first reports the port as open. The second ends with an error like this:

```text
** server can't find store: NXDOMAIN
```

But maybe only the *name* is missing? Look up the address and try it directly:

```bash
docker inspect -f "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}" dc04-store
docker exec dc04-proxy nc -zv -w 3 172.19.0.2 6379
```

Use the address from the first command in the second. It fails or times out: there is no path between
the networks. An attacker who controls the proxy cannot reach your data directly.

Finally, `--internal` in action. The store cannot reach the internet, and the API can:

```bash
docker exec dc04-store wget -qO- -T 5 http://example.com
docker exec dc04-api wget -qO- -T 5 http://example.com
```

## Step 5 · Puzzle A

Replace the proxy with one that uses a broken configuration:

```bash
docker rm -f dc04-proxy
docker run -d --name dc04-proxy --network dc04-frontend -p 8084:80 -v "${PWD}/broken/default.conf:/etc/nginx/conf.d/default.conf:ro" nginx:alpine
curl.exe -i http://localhost:8084/api/
docker logs dc04-proxy
```

`/` still works, and `/api/` answers `502 Bad Gateway`. Do not open the configuration file yet. Which
two facts in the error line give the answer?

::: details Solution
```text
connect() failed (111: Connection refused) while connecting to upstream, ... upstream: "http://127.0.0.1:3000/"
```
The reason is *refused*, and the upstream is `127.0.0.1`: the proxy is calling itself. Nothing listens
on port 3000 in the proxy container. In `broken/default.conf`, change `proxy_pass http://127.0.0.1:3000/;`
to `proxy_pass http://api:3000/;`, or start the proxy with `proxy/default.conf` again.
:::

## Step 6 · Puzzle B

Restore the good proxy, and replace the API with one that reads its settings from a file:

```bash
docker rm -f dc04-proxy dc04-api
docker run -d --name dc04-api --network dc04-frontend --network-alias api --env-file broken/api.env dc04-api
docker network connect dc04-backend dc04-api
docker run -d --name dc04-proxy --network dc04-frontend -p 8084:80 -v "${PWD}/proxy/default.conf:/etc/nginx/conf.d/default.conf:ro" nginx:alpine
curl.exe -i http://localhost:8084/api/
docker logs dc04-proxy
```

502 again. What is different in the log this time? What does `docker logs dc04-api` say? Does the API
work when you ask it from inside its own container?

::: details Solution
The upstream is now a `172.x` address, so the proxy found the right container and was still refused.
The API's log explains why:
```text
api listening on 127.0.0.1:3000
```
It accepts connections only from its own container, which is why
`docker exec dc04-api wget -qO- http://127.0.0.1:3000/` works and the proxy fails. Start it without
`--env-file` (it then listens on `0.0.0.0`), connect the backend network again and restart the proxy:
```bash
docker rm -f dc04-api
docker run -d --name dc04-api --network dc04-frontend --network-alias api dc04-api
docker network connect dc04-backend dc04-api
docker restart dc04-proxy
```
:::

Same symptom, opposite causes: in A the *proxy* used the wrong address, in B the *API* listened on the
wrong one.

## Exercises

1. **Borrow a network.** Without changing the API's image, open a shell that sees exactly the network
   the API sees. Reach the API on `localhost` and the store by name.

   ::: details Solution
   ```bash
   docker run --rm -it --network container:dc04-api alpine:3.22 sh
   ```
   Inside: `wget -qO- http://127.0.0.1:3000/` and `nc -zv store 6379`. Both work, because this
   container shares the API's network namespace.
   :::

2. **The stale address.** Recreate the API so that it gets a different IP address, and watch the proxy
   fail. Then fix it, once by hand and once for good.

   ::: details Solution
   Put another container on the network while the API is gone, so that it takes the free address:
   ```bash
   docker rm -f dc04-api
   docker run -d --name dc04-filler --network dc04-frontend alpine:3.22 sleep 600
   docker run -d --name dc04-api --network dc04-frontend --network-alias api dc04-api
   docker network connect dc04-backend dc04-api
   curl.exe -i http://localhost:8084/api/
   ```
   You should get a 502: nginx still calls the old address, which now belongs to the filler. By hand:
   `docker exec dc04-proxy nginx -s reload`. For good: start the proxy with `proxy/resolver.conf`
   instead of `proxy/default.conf` and repeat the experiment. It recovers within about five seconds
   on its own. Remove the filler with `docker rm -f dc04-filler`.
   :::

3. **Forge an address.** Send `X-Forwarded-For: 1.2.3.4` to `/api/whoami`. What does the API see? Change
   the proxy so that the forged value gets through.

   ::: details Solution
   ```bash
   curl.exe -H "X-Forwarded-For: 1.2.3.4" http://localhost:8084/api/whoami
   ```
   `forwardedFor` does not contain `1.2.3.4`, because the proxy overwrites the header with
   `$remote_addr`. If you replace that with `$proxy_add_x_forwarded_for` and reload, you get
   `1.2.3.4, 172.18.0.1`: the forged value comes first.
   :::

4. **Wrong network.** Start a second proxy named `dc04-proxy2` on `dc04-backend`, without a published
   port. Why does it stop, and what does its log say?

   ::: details Solution
   ```bash
   docker run -d --name dc04-proxy2 --network dc04-backend -v "${PWD}/proxy/default.conf:/etc/nginx/conf.d/default.conf:ro" nginx:alpine
   docker logs dc04-proxy2
   docker rm dc04-proxy2
   ```
   `host not found in upstream`, naming a host it cannot resolve. `web` is not on the backend network,
   and nginx resolves all names in `proxy_pass` before it starts serving.
   :::

5. **Take the store away.** Stop `dc04-store`, call `/api/` and `/`. Which status codes do you get, and
   who produces them?

   ::: details Solution
   `/api/` answers **503** with a JSON body from the *API*: the proxy reached the API, and the API could
   not reach the store. `/` still answers 200. A 502 would have come from the *proxy*. The body tells
   you who is speaking: nginx sends its own small HTML page. Start the store again with
   `docker start dc04-store`. The count has probably continued, because Redis saved it to its volume
   when it was stopped.
   :::

## Stretch goals

- Add a second API container with the same alias `api`, use `proxy/resolver.conf`, and call `/api/`
  repeatedly. Watch `servedBy`.
- Replace nginx with `caddy:alpine` and a five-line Caddyfile (a pull of a few dozen MB).
- Publish the proxy on `127.0.0.1` only, and check from your phone on the same Wi-Fi that it is no
  longer reachable.

## Clean up

```bash
docker rm -f -v dc04-proxy dc04-web dc04-api dc04-store
docker network rm dc04-frontend dc04-backend
docker rmi dc04-web dc04-api
```

## What you practiced

- Creating **user-defined networks** and connecting one container to two of them.
- Using **aliases** as stable names in configuration files.
- Verifying isolation instead of assuming it, by **name** and by **address**.
- Reading a **502**: reason plus upstream address leads to the cause.
- Handling **stale addresses** with a reload or a resolver.

You typed about ten long commands to start four containers. Next, you will write them down once:
[Docker Compose](/modules/05-compose/).
