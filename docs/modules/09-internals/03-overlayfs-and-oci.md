# OverlayFS & the OCI image format

> After this lesson you can explain how image layers become one writable filesystem, read an image's index,
> manifest and config, and say why the same layer has two different digests.

## Why it matters

A Dockerfile downloads a 400 MB archive, unpacks it and deletes it in a third `RUN`. The image is still 400 MB
too large. In a review someone finds a private key in an image, and the author answers: "it is fine, a later
layer removes it". And a pipeline pins an image by digest, but `docker image inspect` prints several hashes
and nobody is sure which one to pin.

All three are about the same two ideas: layers are never changed, only covered, and everything in an image is
named by the hash of its content.

## One view from many directories

The kernel's **overlay** filesystem stacks directories and shows them as one:

| Directory | Role | In Docker |
| --- | --- | --- |
| `lowerdir` | One or more read-only directories, listed from top to bottom | The image layers |
| `upperdir` | One writable directory | The container's writable layer |
| `workdir` | Private scratch space on the same filesystem as `upperdir` | Managed for you |
| merged | The mount point that shows the result | The container's `/` |

You can see it from inside any container. Its root is an overlay mount:

```bash
docker run --rm alpine:3.22 sh -c "mount | head -1"
```

```text
overlay on / type overlay (rw,relatime,lowerdir=/var/lib/…/snapshots/616/fs:/var/lib/…/snapshots/13/fs,upperdir=/var/lib/…/snapshots/617/fs,workdir=/var/lib/…/work)
```

(Paths shortened.) Snapshot 13 is the Alpine layer. The one on top of it holds the few files Docker prepares per
container. Start ten containers and ten `upperdir`s appear, but there is still only one copy of the Alpine
layer on disk, and its pages are cached in memory only once. That is why the tenth container is so cheap.

::: tip 🌉 Bridge
It works like variable lookup in nested scopes: search the innermost scope first, then the one outside it.
An assignment creates a variable in the inner scope and *shadows* the outer one, which still exists unchanged.
:::

### Read, write, delete

- **Read**: the kernel takes the file from the highest layer that has it. No copy is made.
- **Write to an existing file**: the whole file is first copied from the lower layer to `upperdir`, then
  changed. This is **copy-up**. Changing one byte of a 1 GB file copies 1 GB, once. It is a reason to keep databases
  in volumes, which bypass the overlay completely.
- **Delete**: a lower layer is read-only, so the kernel creates a **whiteout** in `upperdir`, a special file
  (a character device with number 0,0) that means "pretend this does not exist".

`docker diff` lists the contents of the upper directory. After adding one file and deleting another in an
nginx container, it shows (shortened):

```text
C /usr/share/nginx/html
A /usr/share/nginx/html/new.txt
D /usr/share/nginx/html/50x.html
```

`D` is the whiteout. Now the opening stories make sense. A `RUN rm big.tar.gz` adds a layer with a whiteout, and
the layer below it still contains the archive. The same goes for the private key: anyone with the image can
extract the lower layer. **Deleting in a later layer hides, it never removes.** Download, use and delete in
one `RUN`, or better, use a [multi-stage build](/modules/06-production-dockerfiles/01-multi-stage). A key that got into a
layer must be replaced.

## What an image is on the wire

In a registry there are no directories, only **blobs** of bytes. The Open Container Initiative (OCI) specifies
how they fit together:

```text
tag  alpine:3.22
  └─▶ index         one entry per platform                (JSON)
        └─▶ manifest   for linux/amd64                    (JSON)
              ├─▶ config   env, cmd, user, history        (JSON)
              ├─▶ layer 0  compressed tar archive
              └─▶ layer 1  compressed tar archive
```

- The **index** maps platforms to manifests. It also carries attestations, listed with the platform
  `unknown/unknown` (see [supply chain](/modules/10-security/04-supply-chain)).
- The **manifest** lists the config and the layers with media type, size and digest.
- The **config** holds everything from your Dockerfile that is not a file: `ENV`, `CMD`, `USER`, the history, and
  the list of layers to stack.
- Each **layer** is a tar archive of the files that changed. A deletion is stored as an empty file with the
  prefix `.wh.`, which is turned into a whiteout when the layer is unpacked.

You can look at the index without pulling anything:

```bash
docker buildx imagetools inspect alpine:3.22
```

```text
Name:      docker.io/library/alpine:3.22
MediaType: application/vnd.oci.image.index.v1+json
Digest:    sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f

Manifests:
  Name:        docker.io/library/alpine:3.22@sha256:9db29348…
  MediaType:   application/vnd.oci.image.manifest.v1+json
  Platform:    linux/amd64
  ...
```

### Content addressing

Every arrow in the diagram is a **digest**: the SHA-256 hash of the exact bytes it points to. This gives you:

- **Integrity.** The client hashes what it received. A changed byte anywhere changes the hash.
- **Deduplication.** Two images with the same base refer to the same blobs, stored and downloaded once.
- **Immutability.** The manifest contains the layer digests and the index contains the manifest digests. One
  hash at the top therefore fixes everything below it.

A tag, in contrast, is a movable label. `alpine:3.22` points to a new index after each patch, while
`alpine@sha256:49340b34…` means the same bytes for ever. Git works the same way, with commits and branches.

## Digest and diffID

Now the confusing part. For the same Alpine layer you can find two hashes:

| Name | Hash of | Found in | Value (example) |
| --- | --- | --- | --- |
| Layer **digest** | The *compressed* blob | Manifest | `sha256:710f3da1…` |
| **diffID** | The *uncompressed* tar | Config, and `docker image inspect` under `RootFS` | `sha256:fdc5834c…` |

Transport needs the first one: check the download before unpacking it. The filesystem needs the second. Compressing
the same tar with another tool or level gives different bytes and another digest, but the diffID stays the
same because the content is the same.

And what do you pin? Neither. Pin the **index digest**, the one after `@`, printed by `docker pull` and
`imagetools inspect`. It is valid on every platform.

## Opening the box: docker save

`docker save` writes an image to a tar archive in the OCI layout:

```bash
docker save -o image.tar alpine:3.22
tar -tf image.tar
```

```text
blobs/sha256/49340b34…      index
blobs/sha256/9db29348…      manifest for linux/amd64
blobs/sha256/812e9931…      config
blobs/sha256/710f3da1…      layer
index.json                  entry point
manifest.json               the older Docker format, for compatibility
oci-layout                  version marker
```

(Order shortened and comments added.) Every file name is the hash of the file, so you can verify an image with
nothing but `sha256sum`. In the lab you do exactly that with a short script. `docker load` reads the archive back,
a practical way to bring images to a machine without network access.

Do not confuse it with `docker export`, which writes the merged filesystem of a *container* as one flat
tar: no layers, no config, no history.

## Where Docker keeps it

Docker has two ways to store images, and which one you have changes some outputs:

| | Classic store | containerd image store |
| --- | --- | --- |
| Default in | Engine up to 28 | Engine 29+ (new installs), new Docker Desktop installs |
| Unpacked by | "Graph driver" `overlay2` | "Snapshotter" `overlayfs` |
| Keeps | Unpacked layers only | Compressed blobs **and** unpacked layers |
| Image ID | Digest of the config | Digest of the index or manifest |
| Multi-platform images and attestations locally | No | Yes |

Upgraded engines keep the store they had. Check yours:

```bash
docker info --format "{{.Driver}} {{.DriverStatus}}"
# overlayfs [[driver-type io.containerd.snapshotter.v1]]     containerd image store
# overlay2 [[Backing Filesystem extfs] ...]                  classic
```

This explains a common surprise: the same image looks larger in `docker images` with the containerd store, because
the compressed blobs are counted too. In both cases the kernel mounts an ordinary overlay.

## ▶ Walkthrough

<SequencePlayer
  title="From a tag to a root filesystem"
  :actors="[
    { id: 'docker', label: 'Docker', icon: '🐳' },
    { id: 'registry', label: 'registry', icon: '📚' },
    { id: 'store', label: 'image store', icon: '🗄️' },
    { id: 'overlay', label: 'overlay mount', icon: '🥞' },
  ]"
  :steps="[
    { from: 'docker', to: 'registry', label: 'GET manifest for tag 3.22', say: 'Docker asks the registry what the tag points to right now.' },
    { from: 'registry', to: 'docker', label: 'index with 8 platforms', kind: 'res', say: 'The answer is an index. Docker picks the entry that matches its own platform, for example linux amd64.' },
    { from: 'docker', to: 'registry', label: 'GET manifest by digest', say: 'From here on everything is requested by digest, so the content cannot change on the way.' },
    { from: 'registry', to: 'docker', label: 'config digest, layer digests', kind: 'res', say: 'The manifest names one config blob and an ordered list of compressed layers.' },
    { from: 'docker', to: 'store', label: 'which blobs are missing?', say: 'Layers that another image already brought are skipped. That is deduplication by content.' },
    { from: 'registry', to: 'store', label: 'layer blobs, hashes checked', kind: 'event', say: 'Each download is hashed and compared with its digest.' },
    { from: 'store', to: 'store', label: 'unpack, compare diffID', kind: 'self', say: 'The layer is decompressed. The hash of the uncompressed tar must match the diffID in the config.' },
    { from: 'store', to: 'overlay', label: 'lowerdir = layers', say: 'When a container is created, the unpacked layers become the read-only lower directories.' },
    { from: 'docker', to: 'overlay', label: 'upperdir = empty directory', say: 'A new empty directory is added on top. This is the writable layer of the container.' },
    { label: 'merged view = root of the container', over: ['store', 'overlay'], say: 'The process sees one ordinary filesystem. Its changes go to the upper directory and vanish with the container.' },
  ]"
/>

## Common pitfalls

::: warning "I removed the secret in the next RUN"
It is in the layer below and in the build cache of everyone who pulled it. Rebuild without it **and** rotate the
secret. [Build secrets](/modules/07-buildkit/02-secrets-and-outputs) avoid the problem.
:::

::: warning chown -R or chmod -R on a large directory
Changing metadata copies the file up as well. `RUN chown -R app /app` can double the size of the image. Use
`COPY --chown=app:app` instead.
:::

::: warning Mounting an overlay on top of an overlay
An `upperdir` cannot be placed on most overlay filesystems. That is why Docker-in-Docker needs a volume for its data,
and why the lab uses a tmpfs for its work directory.
:::

::: warning Comparing image IDs between machines
The ID depends on the image store. To check that two machines run the same image, compare the repository digest:
`docker image inspect` prints it under `RepoDigests`.
:::

## Quiz

<Quiz :questions="[
  { q: 'A container appends one line to a 1 GB file from its image. What happens?', options: ['The line is stored as a small patch in the upper layer', 'The image layer is changed for all containers', 'The whole file is copied to the upper layer first', 'The write fails, because image layers are read-only'], answer: 2, explain: 'OverlayFS works with whole files. This copy-up happens once per file, and it is one reason to keep databases in volumes.' },
  { q: 'What is a whiteout?', options: ['A marker in an upper layer that hides a file below', 'An empty layer created by ENV or CMD', 'A blob that no image refers to any more', 'The space freed when a file is deleted'], answer: 0, explain: 'Lower layers are read-only, so a deletion can only be recorded on top. The data below is still there.' },
  { q: 'Which digest should a Dockerfile pin after <code>FROM alpine:3.22@</code>?', options: ['The diffID of the first layer', 'The digest of the config', 'The digest of the largest layer', 'The digest of the index'], answer: 3, explain: 'The index digest fixes everything below it and works for every platform.' },
  { q: 'Why does one layer have both a digest and a diffID?', options: ['One is SHA-256, the other is SHA-512', 'One hashes the compressed blob, the other the uncompressed tar', 'One belongs to the registry, the other is random', 'One is for amd64, the other for arm64'], answer: 1, explain: 'The digest verifies the transfer. The diffID identifies the content, however it was compressed.' },
  { q: 'What do you get from <code>docker export</code> but not from <code>docker save</code>?', options: ['All layers with their history', 'The environment variables and the command', 'The flat filesystem of a container', 'An archive for docker load'], answer: 2, explain: 'Export writes one merged tar of a container. Save writes the image with its layers and config, and this is what <code>docker load</code> reads.' },
]" />

## Key takeaways

- OverlayFS shows read-only image layers and one writable directory as a single filesystem.
- Writes copy whole files up. Deletions add whiteouts. Nothing in a lower layer ever disappears.
- An image is index → manifest → config + layers, all named by the hash of their content.
- The digest hashes the compressed layer, the diffID the uncompressed one. Pin the index digest.
- `docker save` keeps layers and config, `docker export` flattens a container.
- New installs use the containerd image store, which keeps compressed blobs too and reports larger sizes.
