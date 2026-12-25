# Lab: harden a container

> Take a stack that hands over the host, fix it one line at a time until an audit has no findings, then attack your
> own work.

## Goal

By the end of this lab you will have:

- an audit that judges running containers against 14 rules;
- a Compose file in which a web service and a cache run without root, capabilities or a writable filesystem;
- a secret that is no longer in `docker inspect` or the environment;
- seen for yourself which attacks fail, and which one still works.

<LabLink lab="10-security" :run="['docker compose up -d --build --wait', 'node check.mjs']" />

The app has a **deliberate bug**: `/file?path=…` returns any file that the process may read. It stands in for a real
vulnerability, so that you can look through the eyes of an intruder.

::: warning Keep it on your machine
The insecure stack mounts the Docker socket. It listens on `127.0.0.1` only. Stop it when a step tells you to, and never use the file as a
template.
:::

## Step 1 · See the problem

```bash
cd labs/10-security
docker compose -f compose.insecure.yaml up -d --build
```

Be the attacker. On Windows PowerShell 5.1 use `curl.exe` instead of `curl`:

```bash
curl "http://localhost:8080/"
# visit 1, running as uid 0

curl "http://localhost:8080/file?path=/proc/self/environ" --output -
# ...SIGNING_KEY=demo-signing-key-not-a-real-secret...
```

Root, and the secret for free. Now assume that the bug allowed running commands. What would the mounted socket give you? This harmless request only lists
the containers of your **host**, from inside the web container:

```bash
docker compose -f compose.insecure.yaml exec web node -e "require('http').get({socketPath:'/var/run/docker.sock',path:'/containers/json'},r=>{let s='';r.on('data',d=>s+=d).on('end',()=>JSON.parse(s).forEach(c=>console.log(c.Names[0])))})"
```

No password was needed. The same API also creates containers with any host directory mounted. This is why the socket counts as root on the host.

## Step 2 · Run the audit

```bash
node audit.mjs dc-10-insecure-web-1 dc-10-insecure-cache-1
```

```text
dc-10-insecure-web-1
  ✘ runs as a non-root user  (User is "root")
  ✔ is not privileged
  ✘ has a read-only root filesystem
  ✘ drops ALL capabilities
  ✘ adds no dangerous capability  (adds SYS_ADMIN, NET_ADMIN)
  ✘ sets no-new-privileges
  ✘ keeps seccomp and AppArmor on
  ✔ shares no host namespace
  ✘ cannot reach the Docker socket
  ✔ mounts no sensitive host path
  ✘ has a memory limit
  ✘ has a process limit
  ✘ has no secret in its environment  (found SIGNING_KEY)
  ✔ publishes no port on all interfaces
```

followed by the cache. Without Node on your machine, run the script in a container:

```bash
docker inspect dc-10-insecure-web-1 | docker run --rm -i -v "${PWD}/audit.mjs:/audit.mjs:ro" node:24-alpine node /audit.mjs
```

The script only reads the output of `docker inspect`. Open it: each rule is one line, and you can add your own.

## Step 3 · Fix it, one line at a time

Stop the insecure stack and make a copy to work on:

```bash
docker compose -f compose.insecure.yaml down
cp compose.insecure.yaml compose.work.yaml
```

Change the first line that is not a comment to `name: dc-10-work`. After **every** change, start and audit again:

```bash
docker compose -f compose.work.yaml up -d --wait
node audit.mjs dc-10-work-web-1 dc-10-work-cache-1
```

Work in the order of effect:

1. **Remove the socket.** Delete the `volumes:` entry. The app never used it, which is the usual result when somebody asks.
2. **Remove the extra powers.** Delete `cap_add` and the `seccomp=unconfined` line.
3. **Change the user** to `'1000:1000'`.
4. **Drop everything else.** Add `cap_drop: [ALL]` and `security_opt: ['no-new-privileges:true']`.
5. **Freeze the filesystem.** Add `read_only: true`, then call `/scratch`:

   ```bash
   curl http://localhost:8080/scratch
   # EROFS: read-only file system, open '/tmp/scratch.txt'
   ```

   The app needs a place for temporary files. Give it a `tmpfs` for `/tmp`, with a size and `noexec`.
6. **Limit it.** `mem_limit`, `memswap_limit`, `pids_limit`, `cpus`.
7. **Move the secret to a file.** Replace `SIGNING_KEY` by `SIGNING_KEY_FILE`, grant the secret and define it at the end of the file.
8. **Separate the networks** and stop publishing the port of the cache.

### The cache is different

Give `cache` the same treatment. After `cap_drop: [ALL]` it does not start:

```bash
docker compose -f compose.work.yaml logs cache
```

The entrypoint of the Redis image begins as root, wants to change the owner of `/data` and then to switch to the user `redis`. Both need capabilities. You do not
have to give them back: start as the final user, with a directory that belongs to it.

```yaml
    user: '999:1000'
    tmpfs:
      - /data:size=16m,uid=999,gid=1000,mode=700,noexec,nosuid,nodev
```

(Find such numbers with `docker run --rm redis:7-alpine id redis`.) This cache keeps nothing, so a tmpfs is enough. A database gets a volume
with the right owner.

When the audit says `No findings`, compare your file with `compose.yaml`. It uses a YAML anchor, so that both services share one list.

## Step 4 · Attack the result

```bash
docker compose -f compose.work.yaml down
docker compose up -d --build --wait
node audit.mjs dc-10-security-web-1 dc-10-security-cache-1
```

Now try what an intruder would try. Open a shell in the web container and run the commands one by one:

```bash
docker compose exec web sh
```

```bash
touch /app/evil.js                        # Read-only file system
cp /bin/busybox /tmp/tool && /tmp/tool    # Permission denied (noexec)
unshare -U id                             # Operation not permitted
ls /var/run/docker.sock                   # No such file or directory
grep -E "CapEff|NoNewPrivs|Seccomp:" /proc/self/status
exit
```

```text
CapEff:	0000000000000000
NoNewPrivs:	1
Seccomp:	2
```

(2 means that a filter is active.) Root does not help either:

```bash
docker compose exec -u 0 web chown 1000 /etc/passwd
# fails: the filesystem is read-only, and root has no CHOWN capability
```

And the cache has no way out. It has a route to its own network, but no `default` route:

```bash
docker compose exec cache ip route
```

## Step 5 · The attack that still works

```bash
docker inspect dc-10-security-web-1 --format '{{.Config.Env}}'
curl "http://localhost:8080/file?path=/proc/self/environ" --output -
```

Both show only `SIGNING_KEY_FILE=/run/secrets/signing_key`. But the app has to read its key, so the bug in the app can read it too:

```bash
curl "http://localhost:8080/file?path=/run/secrets/signing_key"
# demo-signing-key-not-a-real-secret
```

This is the honest limit of the lab. Hardening keeps the intruder in one container. It does not repair the app, and it does not protect
what the app itself may see. So you still fix the bug, rotate the key and ask whether this service needed the key at all.

## Exercises

1. **Extend the audit.** Add a rule: the image must be named with a digest or a tag other than `latest`.

   ::: details Solution
   ```js
   ['uses a fixed image version', (c) => /@sha256:|:(?!latest$)[^/:]+$/.test(c.Config.Image) || c.Config.Image],
   ```
   The image `dc10-web` has no tag, so it is now a finding. Give it one in `compose.yaml`.
   :::

2. **Rotate the key** without rebuilding the image, and prove that the new one is in use.

   ::: details Solution
   ```bash
   curl "http://localhost:8080/sign?message=hi"
   echo "demo-key-number-two" > secrets/signing_key.txt
   docker compose up -d --force-recreate web
   curl "http://localhost:8080/sign?message=hi"
   ```
   The signature changes. The app reads the file only at the start, so it needs a restart. How would you accept old signatures for one more day? The app needs
   two keys for this: sign with the new one, accept both.
   :::

3. **Fork bomb, small size.** Start 150 background processes in `web`. What stops them, and does the app survive?

   ::: details Solution
   ```bash
   docker compose exec web sh -c 'for i in $(seq 1 150); do sleep 1 & done'
   # sh: can't fork: Resource temporarily unavailable
   curl http://localhost:8080/healthz
   ```
   `pids_limit: 100` is the reason. The app answers, because it already has its threads. Without a limit, a real fork bomb would take the host with it.
   :::

4. **Who can see the cache?** Start a container on the network `dc-10-security_front` and try to find `cache`. Then try `dc-10-security_back`.

   ::: details Solution
   ```bash
   docker run --rm --network dc-10-security_front redis:7-alpine redis-cli -h cache ping
   docker run --rm --network dc-10-security_back redis:7-alpine redis-cli -h cache ping
   ```
   The first one cannot resolve the name. The second one prints `PONG` without a password. The network is a layer, not a replacement for authentication. Add
   `--requirepass` or an ACL file for the next one.
   :::

5. **Repair the bug.** Change the route `/file` so that it returns only files from one directory.

   ::: details Solution
   ```js
   '/file': (q) => {
     const root = '/app/public'
     const path = resolve(root, q.get('path') ?? '')
     if (!path.startsWith(root + '/')) throw new Error('not allowed')
     return readFileSync(path, 'utf8')
   },
   ```
   With `import { resolve } from 'node:path'`. Checking the *resolved* path is the important part: searching the input for `..` misses absolute paths.
   For symbolic links in that directory you would need `realpathSync` as well.
   :::

## Optional · Scan the image

The scanner image is well over 100 MB and downloads a vulnerability database, so this step is not part of the check:

```bash
docker save -o web.tar dc10-web
docker run --rm -v "${PWD}/web.tar:/web.tar:ro" -v dc10-trivy:/root/.cache aquasec/trivy:0.77.0 image --input /web.tar --severity HIGH,CRITICAL --ignore-unfixed
docker volume rm dc10-trivy
```

Scanning an archive means that the scanner does not need the Docker socket. For each finding, ask the triage questions from
[lesson 4](/modules/10-security/04-supply-chain). Delete `web.tar` afterwards.

## Stretch goals

- Put `audit.mjs` into a CI job that starts the stack and fails on findings.
- Replace the socket mount of a real tool you use by a filtering proxy, with only the requests it needs.
- Take one of your own Compose projects and write down for each service: user, writable paths, networks, secrets. The gaps are your to-do list.

## Check and clean up

```bash
node check.mjs
docker compose down
docker compose -f compose.work.yaml down
docker rmi dc10-web
```

`check.mjs` creates the insecure containers without starting them, audits both versions and repeats the attacks of step 4.

## What you practiced

- Reading a container's risks from `docker inspect`.
- Hardening in small steps, with a test after each.
- Fixing the usual breakage: a temporary directory, and an image that starts as root.
- Moving a secret from a variable to a file, and rotating it.
- Naming what hardening does **not** solve.

Next: [Operating Containers](/modules/11-operations/).
