# Lab: Kubernetes in a container

> Start a real Kubernetes cluster as a single container, run an app with three replicas, take pods away from it,
> update it under load, release a broken version and undo it.

## Goal

By the end of this lab you will have:

- a working single-node cluster (**k3s**) without installing anything on your machine;
- an app with **three replicas**, a Service, probes, resource limits and external configuration;
- seen **self-healing**, a **rolling update** without an interruption, and a broken release that no user notices.

<LabLink lab="12-orchestration" :run="['docker compose up -d --wait', 'docker compose exec k3s kubectl get nodes']" />

::: warning Before you start
The lab downloads the k3s image (roughly 90 MB compressed, several times that unpacked) and needs about 1.5 GB of
free disk and internet access. The k3s container runs **privileged**, because it creates containers itself. On your
own machine for a lab that is fine. It is not a pattern for servers.
:::

## Step 0 · A shorter kubectl

`kubectl` is already in the k3s container. Define a shortcut for this terminal session.

```bash
# bash, zsh
cd labs/12-orchestration
k() { docker compose exec k3s kubectl "$@"; }
```

```powershell
# PowerShell
cd labs/12-orchestration
function k { docker compose exec k3s kubectl @args }
```

All following commands are run in this folder. In PowerShell, use `curl.exe` instead of `curl`.

## Step 1 · Build three versions

```bash
docker build --provenance=false --build-arg VERSION=v1 -t dc12-hello:v1 app
docker build --provenance=false --build-arg VERSION=v2 -t dc12-hello:v2 app
docker build --provenance=false --build-arg VERSION=v3 --build-arg BROKEN=1 -t dc12-hello:v3 app
```

The app answers `/` with the name of its pod and its version. It also has `/livez` and `/readyz`. Version 3 is
broken on purpose: it starts normally, but `/readyz` always returns 503. `--provenance=false` leaves out the build
attestation, so the exported archive contains one plain image per tag.

## Step 2 · Start the cluster

```bash
docker compose up -d --wait
k get nodes
```

The first start downloads the image. After that, the cluster is ready in well under a minute, often in 10 to 20 seconds.
The health check in `compose.yaml` waits until the node is ready. Expected (the age differs):

```text
NAME   STATUS   ROLES           AGE   VERSION
k3s    Ready    control-plane   6s    v1.37.4+k3s1
```

Look at what a cluster consists of before you have deployed anything: `k get pods -A`. With the optional k3s add-ons
switched off, you see just two pods: CoreDNS, the DNS server for Service names, and `helm-install-gateway-api-crd-…`, a job
that k3s runs once during setup. It ends as `Completed`, and `0/1` is normal for it.

## Step 3 · Get the images into the cluster

The cluster has its own containerd and cannot see the images of your Docker Engine. Normally a registry is the link
between them. Here you carry the images over as a file:

```bash
docker save -o images.tar dc12-hello:v1 dc12-hello:v2 dc12-hello:v3
docker compose exec k3s ctr images import images.tar
```

The current folder is mounted into the container as its working directory, so `images.tar` is available there. Avoid
`docker save | …` in Windows PowerShell: its pipe treats binary data as text and damages the archive.

Two details in `k8s/deployment.yaml` are important for this:

- `imagePullPolicy: IfNotPresent`: use the local image, do not ask a registry.
- A tag other than `latest`. With `latest`, the default would be `Always`, and the pull would fail.

## Step 4 · Deploy

Read the three files in `k8s/` first. Which parts do you recognise from Compose? Then:

```bash
k apply -f k8s/
k rollout status deployment/hello
k get deployment,replicaset,pods,service
```

Expected (the random parts of the names differ):

```text
configmap/hello-config created
deployment.apps/hello created
service/hello created
Waiting for deployment "hello" rollout to finish: 0 of 3 updated replicas are available...
Waiting for deployment "hello" rollout to finish: 1 of 3 updated replicas are available...
Waiting for deployment "hello" rollout to finish: 2 of 3 updated replicas are available...
deployment "hello" successfully rolled out
NAME                    READY   UP-TO-DATE   AVAILABLE   AGE
deployment.apps/hello   3/3     3            3           2s

NAME                               DESIRED   CURRENT   READY   AGE
replicaset.apps/hello-846d4d598f   3         3         3       2s

NAME                         READY   STATUS    RESTARTS   AGE
pod/hello-846d4d598f-c9sks   1/1     Running   0          2s
pod/hello-846d4d598f-gz7md   1/1     Running   0          2s
pod/hello-846d4d598f-wr74r   1/1     Running   0          2s

NAME                 TYPE        CLUSTER-IP    EXTERNAL-IP   PORT(S)        AGE
service/hello        NodePort    10.43.58.80   <none>        80:30080/TCP   2s
service/kubernetes   ClusterIP   10.43.0.1     <none>        443/TCP        19s
```

You wrote a Deployment. It created a ReplicaSet, and that created three pods. The names show the relationship:
`hello-` + ReplicaSet hash + pod suffix.

Now call the app several times:

```bash
curl http://localhost:8080
curl http://localhost:8080
curl http://localhost:8080
```

```text
hello from hello-846d4d598f-c9sks running v1
hello from hello-846d4d598f-gz7md running v1
hello from hello-846d4d598f-wr74r running v1
```

Different pods answer. The path of a request: port 8080 of your machine → port 30080 of the k3s container (Compose) →
Service `hello` (NodePort) → port 3000 of a ready pod. If port 8080 is taken, set `WEB_PORT` before step 2.

## Step 5 · Scale and delete

Open a second terminal, define the shortcut there too, and watch: `k get pods -w`. In the first one:

```bash
k scale deployment/hello --replicas=5
k scale deployment/hello --replicas=3
```

Then delete a pod. Take a name from `k get pods`:

```bash
k delete pod hello-846d4d598f-c9sks
k get pods
```

There are three pods again, and one of them is only seconds old. You did not restart anything. The ReplicaSet saw "2
of 3" and created one. Compare with `docker rm -f` in a Compose project, where the container simply stays away.

## Step 6 · Rolling update to v2

Start a client that calls the app about five times a second, and leave it running in the second terminal:

```bash
# bash
while true; do curl -s -m 2 http://localhost:8080 || echo FAILED; sleep 0.2; done
```

```powershell
# PowerShell
while ($true) { curl.exe -s -m 2 http://localhost:8080; if ($LASTEXITCODE) { 'FAILED' }; Start-Sleep -Milliseconds 200 }
```

In the first terminal:

```bash
k set image deployment/hello hello=dc12-hello:v2
k rollout status deployment/hello
```

The client shows a mixture of `v1` and `v2` for a few seconds, then only `v2`, and there should be no `FAILED`. Reasons in
the manifest: `maxUnavailable: 0`, the readiness probe, and the `preStop` pause of five seconds, during which an old pod
keeps serving.

```bash
k get replicasets
k rollout history deployment/hello
```

```text
NAME               DESIRED   CURRENT   READY   AGE
hello-7666dcf79b   3         3         3       4s
hello-846d4d598f   0         0         0       26s
```

The old ReplicaSet still exists, with 0 pods. It is your way back.

## Step 7 · A broken release

Let the client run, and release v3:

```bash
k set image deployment/hello hello=dc12-hello:v3
k rollout status deployment/hello --timeout=90s
```

After about a minute the command ends with an error:

```text
Waiting for deployment "hello" rollout to finish: 1 out of 3 new replicas have been updated...
error: deployment "hello" exceeded its progress deadline
```

Look at your client: it still receives `v2`, without interruption. Now examine the cause as in
[module 11](/modules/11-operations/03-debugging):

```bash
k get pods
k describe pod hello-NAME-OF-THE-NEW-POD
```

There are four pods. Three are `1/1`, and the new one is `Running` but `0/1`. At the end of `describe`, under
*Events*, you find the reason: `Readiness probe failed: HTTP probe failed with statuscode: 503`.
An earlier `connection refused` in the same list is harmless: the first probe came before the app had opened its port.

Go back:

```bash
k rollout undo deployment/hello
k rollout status deployment/hello
```

`undo` prints a warning that the Deployment was previously managed with `kubectl apply`. It means what it says: your file still
names another version, and the next `apply` will bring that one back. In a real project you would now correct the version in
Git as well.

## Exercises

1. **Wedge a pod.** Simulate a deadlock with `curl -X POST http://localhost:8080/wedge` and watch
   `k get pods -w`. What happens first, and what happens later? Why do users not notice?

   ::: details Solution
   One pod now answers `/readyz` with 503 and `/livez` with 500. Readiness fails first (2 failures, 2 seconds apart):
   the pod goes to `0/1` and receives no more traffic. After three failed liveness checks (5 seconds apart) the kubelet
   restarts the **container**: `RESTARTS` goes to 1, while the pod keeps its name. In plain Docker, the container
   would remain `unhealthy` forever.
   :::

2. **Change the configuration.** Set `GREETING: ahoy` in `k8s/config.yaml` and run
   `k apply -f k8s/config.yaml`. Why does the app still say hello? Make it change without an interruption.

   ::: details Solution
   Environment variables are read when the container starts. `k rollout restart deployment/hello` replaces the pods step
   by step, with the same rules as an update.
   :::

3. **Read a Secret.** Create one with
   `k create secret generic demo --from-literal=password=not-a-real-password` and get the plain text back.

   ::: details Solution
   ```bash
   k get secret demo -o jsonpath='{.data.password}'
   ```
   prints `bm90LWEtcmVhbC1wYXNzd29yZA==`. Any base64 decoder turns it back, for example
   `docker run --rm alpine:3.22 sh -c 'echo bm90LWEtcmVhbC1wYXNzd29yZA== | base64 -d'`. Encoding is not encryption.
   :::

4. **Use the Service name.** Call the app from *inside* the cluster, without the NodePort.

   ::: details Solution
   ```bash
   k exec deploy/hello -- wget -qO- http://hello
   ```
   CoreDNS resolves `hello` to the virtual IP of the Service, on port 80. That is the same idea as service names in
   Compose. `http://hello.default` works as well, because `default` is the namespace.
   :::

5. **An impossible request.** Set `requests.memory` and `limits.memory` in `k8s/deployment.yaml` to `900Gi` and
   apply the file. What is the state of the new pod, and where is the reason?

   ::: details Solution
   It stays `Pending`. `k describe pod …` shows an event like `0/1 nodes are available: 1 Insufficient memory`. The
   scheduler does not find a node, and the old pods keep running. Undo your change and apply again. Note that `apply`
   also sets the image back to what the file says: `v1`.
   :::

## Stretch goals

- With Node 24, run `node check.mjs`. It repeats the lab in a separate throwaway cluster on port 18121, including a
  client that counts failed requests during the update.
- Remove the `preStop` block and the readiness probe, apply, and repeat step 6. Do you see `FAILED`?
- Convert the Compose file of [module 5](/modules/05-compose/lab) with Kompose and list what is missing.

## Clean up

```bash
docker compose down -v
docker rmi dc12-hello:v1 dc12-hello:v2 dc12-hello:v3 rancher/k3s:v1.37.4-k3s1
rm images.tar
```

The complete cluster lived in one container, so nothing remains. To pause it instead, use `docker compose stop` and
later `docker compose start`.

## What you practiced

- Translating what you know (image, port, environment, health check) into a **Deployment**, a **Service** and a
  **ConfigMap**.
- Watching the **reconciliation loop** replace pods and stop at a bad version.
- Separating **readiness** from **liveness**, and seeing what each of them triggers.
- Debugging in a cluster: `get`, `describe`, events, logs.

Next: put everything together in the [Capstone: Dockyard](/modules/13-capstone/).
