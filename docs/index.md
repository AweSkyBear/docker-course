---
layout: home

hero:
  name: Docker
  text: from first container to production
  tagline: A free, hands-on course in three levels. Start with docker run, finish by building a container by hand, hardening it and rolling it out on Kubernetes.
  image:
    src: /favicon.svg
    alt: Docker Course
  actions:
    - theme: brand
      text: Start learning →
      link: /start/
    - theme: alt
      text: Browse modules
      link: /progress
    - theme: alt
      text: Capstone project
      link: /modules/13-capstone/

features:
  - icon: 🌱
    title: "Beginner: run and build"
    details: What a container really is, docker run flag by flag, your first Dockerfile, volumes that survive, and containers that find each other by name.
  - icon: 🧩
    title: "Intermediate: compose"
    details: Whole environments in one file, with health-gated startup, profiles, and a development loop that reloads as you type.
  - icon: 📦
    title: "Intermediate: ship"
    details: Multi-stage, non-root images that stop gracefully; BuildKit caches and secrets; multi-platform builds; GitHub Actions pipelines.
  - icon: 🔬
    title: "Advanced: under the hood"
    details: Namespaces, cgroups, OverlayFS, containerd and runc. You will assemble a working container without Docker.
  - icon: 🛡️
    title: "Advanced: secure and operate"
    details: Least privilege, secrets, scanning, SBOMs and signing; logs, limits, metrics and a calm method for debugging broken containers.
  - icon: ☸️
    title: "Advanced: orchestrate"
    details: Pods, deployments, probes and rolling updates on a real Kubernetes running in a container, and how to tell whether you need it.
---

<div class="vp-doc" style="max-width: 1152px; margin: 48px auto 0; padding: 0 24px;">

## How every lesson works

| | |
| --- | --- |
| 📖 **Text** | Clear explanations that start from what you already know as a developer. |
| ▶ **Animated walkthroughs** | Narrated, step-by-step animated diagrams: the course's built-in videos. Turn on 🔊 *Narrate* to listen. |
| 🎬 **Curated videos** | Optional short explainers from well-known educators. |
| ✅ **Quizzes** | Quick checks with explanations after each lesson. |
| 🧪 **Labs** | Every module ends with something you run, break and fix. Docker is all you need installed. |
| 🏁 **Capstone** | Containerize, harden and ship *Dockyard*, a five-service app. |

## Course map

<CourseProgress compact />

</div>
