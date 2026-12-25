# Lab 02: containerize a web app

Turn a small web app, the *quote board*, into an image: write the Dockerfile, make the cache work for you,
configure the app from outside, then push the image to a registry and pull it back.
The guided version with expected output is on the course site: *Module 02 → Lab*.

**You need:** Docker, running. Images used: `node:24-alpine` and `registry:3`. Node on your machine is optional.

## The app

`server.mjs` serves a page and a small JSON API. It has **no dependencies**. So that you can still experience a slow
install step, `tools/install.mjs` pretends to be `npm ci`: it takes five seconds and writes to `vendor/`.

| Variable | Default | Effect |
| --- | --- | --- |
| `PORT` | `3000` | Port to listen on |
| `BOARD_TITLE` | `Quote board` | Heading of the page |
| `BOARD_COLOR` | `#1d63ed` | Accent colour |
| `APP_VERSION` | `dev` | Shown in the footer |

| File | Purpose |
| --- | --- |
| `server.mjs`, `public/`, `quotes.json`, `package.json` | The app |
| `tools/install.mjs` | The pretend dependency install |
| `private-notes.txt` | Must **not** end up in the image |
| `solution/` | Reference Dockerfiles, ignore file and entrypoint script. Try it yourself first |
| `check.mjs` | Optional automated check of the solution. Needs Node 24: `node check.mjs` |

## Run it

1. Write a `Dockerfile` in this folder: Node 24 on Alpine, work in `/app`, copy everything, run
   `node tools/install.mjs`, start `node server.mjs`.
2. Build and run it, then open http://localhost:8080:

   ```bash
   docker build -t dc02-quotes:1.0.0 .
   docker run -d --name dc02-app -p 8080:3000 dc02-quotes:1.0.0
   ```

3. Add a `.dockerignore`, so that `private-notes.txt` and other clutter stay out.
4. Change `server.mjs` and build again. The slow step runs again. Reorder the Dockerfile until it does not.
5. Configure the app at start-up:

   ```bash
   docker rm -f dc02-app
   docker run -d --name dc02-app -p 8080:3000 -e BOARD_TITLE="Team wisdom" -e BOARD_COLOR=crimson dc02-quotes:1.0.0
   ```

6. Push the image to a registry of your own, delete the local copy, and pull it back:

   ```bash
   docker run -d --name dc02-registry -p 127.0.0.1:5001:5000 registry:3
   docker tag dc02-quotes:1.0.0 localhost:5001/dc02-quotes:1.0.0
   docker push localhost:5001/dc02-quotes:1.0.0
   docker image rm localhost:5001/dc02-quotes:1.0.0
   docker pull localhost:5001/dc02-quotes:1.0.0
   ```

Stuck? Build the reference solution with
`docker build -t dc02-quotes:1.0.0 -f solution/Dockerfile .`

## Exercises

1. Show the version `1.1.0` in the footer without editing a file of the app.
2. Find the layer that is responsible for most of the image's size.
3. Prove that deleting a file in a later step does not make an image smaller.
4. Run the image by digest instead of by tag.
5. Make the container refuse to start when `BOARD_TITLE` is missing.

Solutions are in the lab page on the course site (`docs/modules/02-building-images/lab.md`).

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `failed to read dockerfile: open Dockerfile: no such file or directory` | You are in another folder, or the file is called `Dockerfile.txt`. |
| `Cannot find module '/app/server.mjs'` | The file was not copied. Check `COPY`, `WORKDIR` and `.dockerignore`. |
| The page does not load, but the container runs | The right side of `-p` must be 3000, the port of the app. |
| `port is already allocated` | Use another host port, such as `-p 8081:3000` or `-p 127.0.0.1:5002:5000`. |
| A change does not appear | Build again, **then** remove the container and run a new one. |
| `exec /usr/local/bin/docker-entrypoint.sh: no such file or directory` | The script has Windows line endings. Save it with LF. |

## Clean up

```bash
docker rm -f -v dc02-app dc02-registry
docker image rm dc02-quotes:1.0.0 localhost:5001/dc02-quotes:1.0.0
docker images "dc02-*"
```

The last command lists what is left over from the exercises. Remove those by name as well.
