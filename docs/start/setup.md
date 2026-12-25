# Set up your environment

> After this lesson you have a working Docker installation (or a free cloud workspace), you can prove
> that it works, and you know what to check when it does not.

## Why it matters

Say a project needs PostgreSQL 17, Redis and a specific Node version. Installing all three on your
laptop takes an afternoon. The next project needs PostgreSQL 15, and now they fight over the same port
and the same `PATH`.

With Docker, you install **one** tool. Everything else arrives in containers that you can delete
without a trace. That makes this the last complicated installation in the course, so it is worth
getting right and checking properly.

## What you are installing

"Docker" is really a few pieces that work together:

| Piece | What it does |
| --- | --- |
| **Docker Engine** | A background program (a *daemon*) that builds images and runs containers. It needs Linux. |
| **Docker CLI** | The `docker` command you type. It sends requests to the engine. |
| **Docker Compose** | A CLI plugin, `docker compose`, that starts several containers from one file. |
| **Docker Desktop** | An app for Windows, macOS and Linux that bundles all of these with a small Linux virtual machine and a graphical interface. |

Containers in this course are Linux containers, so they need a Linux kernel. On Linux you already have
one. On Windows and macOS, a tool such as Docker Desktop runs a small Linux virtual machine for you.

## Pick an option

| Your situation | Recommended |
| --- | --- |
| Windows 10 or 11 | Docker Desktop with WSL 2 |
| macOS | Docker Desktop or OrbStack |
| Linux | Docker Engine with the Compose plugin |
| You may not install software, or your disk is nearly full | GitHub Codespaces |
| You want a free, open-source alternative | Podman Desktop |

Plan for about 10 GB of free disk space if you want to complete the whole course.

### Windows: Docker Desktop with WSL 2

WSL 2, the Windows Subsystem for Linux, runs a real Linux kernel inside Windows. Docker Desktop uses it.

1. Open PowerShell **as administrator**, run the command below, then restart Windows if asked.

   ```powershell
   wsl --install
   ```

   If WSL is already installed, run `wsl --update` instead.
2. Download and run the installer from the
   [Docker Desktop for Windows page](https://docs.docker.com/desktop/setup/install/windows-install/).
   That page also lists the supported Windows versions. Keep **Use WSL 2** selected.
3. Start Docker Desktop from the Start menu and wait until it reports that the engine is running. The
   first start can take a few minutes.

You can use `docker` from PowerShell, Windows Terminal or a WSL shell. PowerShell is a good default for
this course.

::: warning Using Git Bash on Windows?
Git Bash rewrites arguments that look like Linux paths. `docker exec web cat /etc/hostname` may turn into
a request for `C:/Program Files/Git/etc/hostname`. Use PowerShell or WSL for the labs, or run
`export MSYS_NO_PATHCONV=1` in Git Bash first.
:::

### macOS: Docker Desktop or OrbStack

- **[Docker Desktop](https://docs.docker.com/desktop/setup/install/mac-install/)**: choose the download
  that matches your chip, Apple silicon or Intel. Drag the app to *Applications* and open it once.
- **[OrbStack](https://orbstack.dev)**: a lighter alternative that provides the same `docker` and
  `docker compose` commands. It is free for personal use.

Install one of them, not both, while you are learning. Otherwise it is easy to lose track of which
engine your commands reach.

### Linux: Docker Engine and the Compose plugin

Follow the [official instructions for your distribution](https://docs.docker.com/engine/install/). They
add Docker's package repository and install the engine, the CLI, containerd, Buildx and Compose. On
Ubuntu the last step is:

```bash
sudo apt-get install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
```

Then allow your user to use Docker without `sudo`:

```bash
sudo usermod -aG docker $USER
```

Log out and back in for the new group to take effect.

::: warning The docker group is as powerful as root
Anyone who can talk to the Docker engine can take over the machine. On your own laptop that is an
acceptable trade. On a shared server, think before adding people to the group.
[Module 10](/modules/10-security/) explains why.
:::

### Podman

[Podman Desktop](https://podman-desktop.io) runs the same images without a central daemon. With its
Docker compatibility enabled, most `docker` commands in the beginner and intermediate modules work as
written. Output and some details differ, and the advanced modules look inside Docker itself. If this is
your first contact with containers, Docker is the smoother start.

### What about the licence?

The Docker Engine and CLI are open source. **Docker Desktop** is free for personal use, education,
non-commercial open source and small businesses. Larger companies and government bodies need a paid
subscription. At the time of writing, "larger" means more than 250 employees **or** more than 10 million
US dollars in annual revenue. Terms change, so check
[the current agreement](https://docs.docker.com/subscription/desktop-license/) before you install it on
a work computer.

## Or use GitHub Codespaces

A Codespace is a Linux machine in the cloud with VS Code in your browser. The course repository contains
a `.devcontainer/` folder that tells GitHub how to prepare one with Docker and Node 24.

1. Fork the course repository on GitHub.
2. On your fork, choose **Code → Codespaces → Create codespace on main**.
3. Wait for the workspace to be built, then use the terminal at the bottom of the window.
4. When a container publishes a port, open the **Ports** tab and click the forwarded address. That
   address replaces `http://localhost:8080` in the instructions.

Personal accounts include a monthly allowance of compute time and storage. Stop a Codespace when you
finish, and delete it when you no longer need it, because a stopped one still uses storage. You can
manage them at [github.com/codespaces](https://github.com/codespaces).

## Optional tools

- **Node 24.** Every lab has a `check.mjs` script that verifies the lab automatically. Run it with
  `node check.mjs`. You can complete all the labs without it.
- **VS Code with Container Tools** (`ms-azuretools.vscode-containers`). It lists containers and images in
  the sidebar and helps you write Dockerfiles. Use the terminal while you learn, then add buttons.
- **curl.** It sends HTTP requests from the terminal and is included with current versions of Windows,
  macOS and most Linux distributions. In Windows PowerShell, type `curl.exe`, because plain `curl` is an
  alias for a different command. A browser works too.

## Get the course code

```bash
git clone https://github.com/YOUR-USER/docker-course.git
cd docker-course
```

Use the address of your fork. Each folder in `labs/` is self-contained.

## Verification checklist

Run these in a **new** terminal. Your version numbers will differ.

| Check | Command | Expected |
| --- | --- | --- |
| CLI installed | `docker --version` | `Docker version 28.x` or newer |
| Engine running | `docker info` | A *Client* and a *Server* section, with no connection error |
| Containers run | `docker run --rm hello-world` | `Hello from Docker!` |
| Compose available | `docker compose version` | `Docker Compose version v2.x` or newer |
| Node (optional) | `node --version` | `v24.x` or newer |

The third check is the important one. It uses the CLI, the engine, your network connection and the
Linux kernel in one go:

```text
$ docker run --rm hello-world
Unable to find image 'hello-world:latest' locally
latest: Pulling from library/hello-world
...
Status: Downloaded newer image for hello-world:latest

Hello from Docker!
This message shows that your installation appears to be working correctly.
```

"Unable to find image locally" looks like an error, but it is only Docker saying that it has to download
the image first.

::: tip 🌉 Bridge
It works like `npx some-tool` or `pipx run some-tool`. If the package is not in the cache, it is
downloaded and then run. The second time, it starts at once.
:::

## ▶ Walkthrough

Here is what happened behind that one command.

<SequencePlayer
  title="docker run hello-world, step by step"
  :actors="[
    { id: 'cli', label: 'docker CLI', icon: '⌨️' },
    { id: 'daemon', label: 'Docker engine', icon: '🐳' },
    { id: 'hub', label: 'Docker Hub', icon: '☁️' },
    { id: 'box', label: 'Container', icon: '📦' },
  ]"
  :steps="[
    { from: 'cli', to: 'daemon', label: 'create from hello-world', say: 'The docker command is only a client. It sends a request to the Docker engine, which runs in the background, or inside a small Linux machine on Windows and macOS.' },
    { from: 'daemon', to: 'daemon', label: 'is the image here?', kind: 'self', say: 'The engine looks in its local image store. The first time, hello-world is not there.' },
    { from: 'daemon', to: 'hub', label: 'pull hello-world:latest', say: 'So it asks Docker Hub, the default registry, for the image.' },
    { from: 'hub', to: 'daemon', label: 'a few kilobytes', kind: 'res', say: 'The image is downloaded and stored on your machine. Next time, this step is skipped.' },
    { from: 'daemon', to: 'box', label: 'create and start', say: 'The engine creates a container from the image and starts the program inside it.' },
    { from: 'box', to: 'cli', label: 'Hello from Docker!', kind: 'res', say: 'The program prints its message, and the engine streams that output to your terminal.' },
    { from: 'box', to: 'box', label: 'program ends', kind: 'self', say: 'The program is finished, so the container stops. A container lives exactly as long as its main program.' },
    { label: 'container removed, image kept', over: ['daemon', 'box'], say: 'The rm flag deletes the stopped container. The image stays, ready for the next run.' },
  ]"
/>

## Troubleshooting

### Cannot connect to the Docker daemon

The CLI works, but nothing answers. On Windows the message mentions
`open //./pipe/dockerDesktopLinuxEngine`. It means the engine is not running.

- **Windows and macOS**: start Docker Desktop and wait until it says the engine is running.
- **Linux**: run `sudo systemctl start docker`. Add `sudo systemctl enable docker` to start it at boot.
- Still failing? Run `docker context ls`. The line with `*` shows which engine your CLI talks to. An old
  context from another tool is a common cause.

### Windows: WSL or virtualization errors

- Run `wsl --update`, then `wsl --shutdown`, and start Docker Desktop again. The shutdown stops every
  running WSL distribution, so save your work first.
- If Windows says virtualization is disabled, open **Task Manager → Performance → CPU** and look for
  *Virtualization: Enabled*. If it is off, turn it on in the BIOS/UEFI settings. It is usually called
  *Intel VT-x*, *AMD-V* or *SVM*.
- On a managed work computer, both may be blocked by policy. Ask your IT department, or use Codespaces.

### Linux: permission denied on docker.sock

```text
permission denied while trying to connect to the Docker daemon socket at unix:///var/run/docker.sock
```

Your user is not in the `docker` group yet, or you have not logged out since adding it. Run `groups` to
check. Do not "fix" it with `chmod 666` on the socket: that gives every user and process on the machine
root-level power.

### Port already in use

`port is already allocated` means another container uses the port. `ports are not available` or `address
already in use` usually points to an ordinary program. Choose another port on the left side of the colon:
`-p 8081:80` instead of `-p 8080:80`. To find the owner:

```bash
docker ps                          # another container?
lsof -i :8080                      # macOS and Linux
netstat -ano | findstr :8080       # Windows, the last column is the process ID
```

### Not enough disk space

Check what Docker is using with `docker system df`. Module 01 shows how to
[clean up safely](/modules/01-first-containers/04-inspect-and-clean-up). In Docker Desktop you can also
move the disk image to another drive in the resource settings.

### Corporate networks

If a pull ends in a timeout or `x509: certificate signed by unknown authority`, a proxy is probably in
the way. The **engine** does the downloading, so proxy variables in your terminal do not help. In Docker
Desktop, set the proxy under **Settings → Resources → Proxies**. On Linux, follow
[the daemon proxy guide](https://docs.docker.com/engine/daemon/proxy/). For certificate errors, ask IT for
the company root certificate, install it in the operating system, and restart Docker.

## Common pitfalls

::: warning Checking only docker --version
That command prints the version of the CLI and never contacts the engine. It succeeds even when the
engine is stopped. Use `docker info` to check both halves.
:::

::: warning Closing Docker Desktop to tidy up
Quitting Docker Desktop stops the engine and every running container. If your database disappears after
you closed "that whale window", this is why.
:::

::: warning Installing two engines at once
Docker Desktop, OrbStack, Podman and an engine inside WSL can coexist, but each has its own images and
containers. If an image you just built "does not exist", check `docker context ls`.
:::

## Quiz

<Quiz :questions="[
  { q: 'Which command proves that the Docker engine is running?', options: ['<code>docker --version</code>', '<code>docker info</code>', '<code>docker --help</code>', '<code>wsl --update</code>'], answer: 1, explain: '<code>docker info</code> has to talk to the engine. The version and help commands are answered by the CLI alone.' },
  { q: 'Why does Docker Desktop run a small virtual machine on Windows and macOS?', options: ['To make containers start faster', 'To keep a backup of your images', 'Because each container needs its own machine', 'Because Linux containers need a Linux kernel'], answer: 3, explain: 'Linux containers share a Linux kernel. Windows and macOS do not have one, so a small Linux machine provides it. All your containers share that one machine.' },
  { q: 'You see <code>Unable to find image hello-world:latest locally</code>. What does it mean?', options: ['Docker will now download the image', 'The installation is broken', 'The image was deleted from Docker Hub', 'You have to log in first'], answer: 0, explain: 'It is information, not an error. The image is not on your machine yet, so Docker pulls it from the registry.' },
  { q: 'On Linux you get <code>permission denied</code> on <code>docker.sock</code>. What is the right fix?', options: ['Make the socket writable for everyone', 'Reinstall Docker', 'Join the <code>docker</code> group and log in again', 'Restart the container'], answer: 2, explain: 'Group membership gives your user access. Making the socket world-writable would give every process on the machine root-level power.' },
]" />

## Key takeaways

- Docker is a **CLI** that talks to an **engine**. Most setup problems come down to the engine not running.
- Linux containers need a Linux kernel. Windows gets one through WSL 2, macOS through a small virtual machine.
- `docker run --rm hello-world` tests the whole chain: CLI, engine, network and kernel.
- Docker Desktop needs a paid subscription in larger companies. The engine and CLI are open source.
- No local installation possible? GitHub Codespaces works for the course.
- Next: [the Docker mental model](/start/mental-model).
