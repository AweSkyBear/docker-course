# Lab: a build, test and release pipeline

> Send a small API through a complete pipeline on your own machine: test it, build it once, push it, deploy it by digest,
> release a broken version, and get back to the good one.

## Goal

By the end you will have:

- **unit tests** in the image build and **integration tests** against a real Postgres, with one exit code for both;
- a release that is **deployed by digest** from a registry of your own;
- an **automatic rollback** of a version that never becomes healthy, and a manual one without a build;
- a **GitHub Actions workflow** that you can copy into a repository.

<LabLink lab="08-cicd" :run="['docker compose -f compose.test.yaml up --build --exit-code-from tests --attach tests', 'node pipeline.mjs ship 1.0.0']" />

The app is an orders API with three endpoints. `pipeline.mjs` plays the part of the CI server and needs Node 24 on your
machine. If you do not have it, the box in step 3 shows the same with plain Docker commands. The outputs below are
abbreviated, and your IDs and digests will differ.

## Step 1 · Run the tests

Read `compose.test.yaml` and the `test` stage in the `Dockerfile`. Which tests run when? Then:

```bash
docker compose -f compose.test.yaml up --build --exit-code-from tests --attach tests
```

The unit tests appear in the *build* output, because they run in the `test` stage:

```text
[test 4/4] RUN npm run test:unit
✔ adds up quantity times price
✔ gives 10 % off from 100.00
✔ rejects empty orders and odd quantities
```

Then Compose starts Postgres, waits until it is healthy, and starts the integration tests:

```text
tests-1  | ✔ stores an order and returns it in the list
tests-1  | ✔ an invalid order is rejected and not stored
tests-1  | ✔ the database itself refuses negative totals
tests-1  | ✔ a second run changes nothing
tests-1  | ✔ the app reports ready when the database answers
```

Check the exit code immediately afterwards (`echo $?` in bash, `$LASTEXITCODE` in PowerShell). It should be `0`. Clean up:

```bash
docker compose -f compose.test.yaml down
```

Take a look at `test/integration/helpers.mjs`. Every test file creates its own database and applies the real migrations.

## Step 2 · Make sure the tests can fail

A pipeline that is always green is worthless. In `src/price.mjs`, change `0.9` to `0.8` and repeat the command from step 1.

The build stops in the `test` stage. No database was started, because Compose did not get that far, and the exit code is
not 0. Undo the change.

Now remove `CHECK (total_cents >= 0)` from `migrations/001_orders.sql` and run the tests again. This time the unit tests
pass, and the integration test *the database itself refuses negative totals* fails. No mock would have shown you that. Undo
this change as well.

## Step 3 · The first release

```bash
node pipeline.mjs ship 1.0.0
```

The script goes through these steps:

```text
▶ test: unit tests while building, integration tests against a real Postgres
▶ build: localhost:5508/dc08/orders-api:sha-<revision>
▶ push: once, tagged with the revision
  sha256:<digest>
▶ deploy: localhost:5508/dc08/orders-api@sha256:<digest>
▶ release: tag the image that is running as 1.0.0
✔ 1.0.0 (<revision>) is live on http://localhost:8080/version
```

In a real project, the revision is the Git commit. Here the script calculates it from the content of the files, so that the lab
works without a repository.

Try the API (`curl.exe` in Windows PowerShell), or open the addresses in a browser:

```bash
curl http://localhost:8080/version
curl http://localhost:8080/readyz
curl http://localhost:8080/orders
```

::: details The same without Node, step by step
Run this in bash. `REV` stands for your commit:

```bash
export REV=manual1 REPO=localhost:5508/dc08/orders-api
docker run -d --name dc08-registry -p 127.0.0.1:5508:5000 registry:3
docker build --build-arg REVISION=$REV -t $REPO:sha-$REV .
docker push $REPO:sha-$REV                     # prints the digest
export API_IMAGE=$REPO@sha256:PASTE_THE_DIGEST
docker compose -p dc08-prod -f compose.deploy.yaml up -d --wait
docker tag $REPO:sha-$REV $REPO:1.0.0
docker push $REPO:1.0.0                        # prints the same digest
```

A rollback is the `docker compose` line with an older digest in `API_IMAGE`.
:::

## Step 4 · Look at what was deployed

```bash
docker inspect -f "{{.Config.Image}}" dc08-prod-api-1
```

```text
localhost:5508/dc08/orders-api@sha256:<digest>
```

The container was started with a digest, not a tag. The registry knows two tags for it:

```bash
curl http://localhost:5508/v2/dc08/orders-api/tags/list
```

```text
{"name":"dc08/orders-api","tags":["1.0.0","sha-<revision>"]}
```

Both point to the same digest. The version number was added after the deployment had succeeded, and nothing was built for it.

Open `compose.deploy.yaml`. There is no `build:` anywhere. This file is all a server would need.

## Step 5 · The second release

Create an order, so that you can check later whether your data survives:

```bash
docker exec dc08-prod-api-1 node -e "fetch('http://127.0.0.1:3000/orders',{method:'POST',body:JSON.stringify({customer:'ada',items:[{quantity:2,unitCents:500}]})}).then(r=>r.text()).then(console.log)"
```

```text
{"id":"1","customer":"ada","totalCents":1000}
```

Now change something visible in `src/app.mjs`, for example the text `not found`, and publish the next version:

```bash
node pipeline.mjs ship 1.1.0
node pipeline.mjs status
```

```text
  1.0.0  sha-<revision>  sha256:<digest>…  2026-12-25T10:00:00.000Z
* 1.1.0  sha-<revision>  sha256:<digest>…  2026-12-25T10:05:00.000Z
```

Look at `http://localhost:8080/orders`: the order is still there. The containers were replaced, but the volume was not.

## Step 6 · A release goes wrong

`--break` builds an image that starts normally but never becomes ready, like an app with a missing setting:

```bash
node pipeline.mjs ship 1.2.0 --break
```

All tests are green, and yet:

```text
✘ the new release did not become healthy

▶ automatic rollback to 1.1.0

✘ release 1.2.0 was not deployed
```

Check `http://localhost:8080/version`. Version 1.1.0 is running again. There is no tag `1.2.0` in the registry either, because the
pipeline assigns it only after a successful deployment.

What would have happened without `--wait` in the deployment command? `docker compose up -d` would have reported success, and the
service would have been down.

## Step 7 · Back by hand

Suppose 1.1.0 is healthy but has a wrong text. No health check notices that, so you decide:

```bash
node pipeline.mjs rollback
```

```text
▶ rollback: 1.1.0 -> 1.0.0, nothing is built
✔ 1.0.0 (<revision>) is live again
```

Watch how long it takes: only as long as the container needs to restart. And `/orders` still contains your order.

## Step 8 · The same on GitHub

Compare `github-workflow/ci.yml` with `pipeline.mjs`. Find the counterpart in the workflow for each step: test, build, push,
tags. What is missing?

::: details Answer
The deployment. The workflow ends with a published image and its digest. Where it goes from there depends on your server. The
[lesson on releases](/modules/08-cicd/03-release-and-deploy) describes the options, and the third stretch goal adds one.

There is also a difference in tagging. The script adds the version to an existing image, while the workflow builds again from the cache when you push a Git
tag.
:::

The file is deliberately not in `.github/workflows/`, because otherwise it would run in the course repository.

## Step 9 · Let the check confirm it

```bash
node check.mjs
```

It copies the lab to a temporary folder, performs all the steps from 1 to 7 there on other ports, and removes everything
afterwards.

## Exercises

1. **A compatible migration.** Add a column `note` to the orders, publish it as 1.3.0, and then go back to the previous version.
   Does that still work?

   ::: details Solution
   `migrations/002_note.sql`:
   ```sql
   ALTER TABLE orders ADD COLUMN note text;
   ```
   Yes. The old version does not know the column, but it is not disturbed by it: its `INSERT` names its columns, and `note` may be NULL. The
   migration stays in the database, and `migrate.mjs` ignores entries for which it has no file. This is the *expand* step.
   :::

2. **An incompatible migration.** Rename `customer` to `customer_name` and adapt the code. Publish it, then roll back. What do you see?

   ::: details Solution
   The rollback itself reports success, because `/readyz` only runs `SELECT 1`. But `/orders` answers with 503, and the log
   contains `column "customer" does not exist`. The image was rolled back, the schema was not. The right way takes several releases: add the
   new column, write both, switch reading, and only later remove the old one.
   :::

3. **A better smoke test.** The deployment in exercise 2 looked successful. Extend the pipeline so that it notices the error.

   ::: details Solution
   Request a real endpoint after the deployment. In `deploy()`:
   ```js
   async function deploy(digest) {
     run(['pull', '--quiet', `${repo}@${digest}`], { quiet: true })
     const up = compose(digest, ['up', '-d', '--wait', '--wait-timeout', '90'], { allowFail: true }).ok
     return up && fetch(`http://localhost:${API_PORT}/orders`).then((r) => r.ok, () => false)
   }
   ```
   `deploy` is now asynchronous, so add `await` in all three places where it is called, and make `rollback` an `async` function.
   Do not put this request in the health check. A health check runs every few seconds and should stay cheap.
   :::

4. **Use the workflow.** Create a repository on GitHub, copy the content of the lab folder into it, move `ci.yml` to
   `.github/workflows/ci.yml`, and push.

   ::: details What you should see
   Two jobs, `test` and `image`. Afterwards, the image appears on the repository page under *Packages*, with the tags `main` and
   `sha-…`. A new package is usually private at first. Open a pull request with a small change, too: it builds, but publishes nothing.
   :::

5. **Pin the actions.** Replace every `@v…` in the workflow with a commit hash.

   ::: details Solution
   ```bash
   git ls-remote https://github.com/actions/checkout "refs/tags/v7*"
   ```
   Then write, for example, `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1`. Add a `dependabot.yml` with the
   ecosystem `github-actions`, so that the hashes stay up to date.
   :::

## Stretch goals

- Remove the gap during a deployment: put a Caddy container with `lb_try_duration` in front of the API, send a request every 100 ms in a loop, and
  count the errors with and without it.
- Rewrite the integration tests with Testcontainers and compare speed and readability.
- If you have a server: add a job `deploy` to the workflow that uses a Docker context over SSH and the digest from
  `needs.image.outputs.digest`.

## Clean up

```bash
node pipeline.mjs down
docker compose -f compose.test.yaml down --rmi local
```

If you used the plain Docker commands:

```bash
docker compose -p dc08-prod -f compose.deploy.yaml down -v    # API_IMAGE must still be set
docker rm -f -v dc08-registry
```

## What you practiced

- Testing at two levels, with a **real database** that exists only for the duration of the tests.
- Building **once** and referring to the result by its **digest** from then on.
- Letting the **health check** decide about a deployment, and returning **automatically or by hand**.
- Recognizing which **migrations** leave the way back open.

You have completed the intermediate level. Next comes a look under the hood:
[Module 09 · Container Internals](/modules/09-internals/).
