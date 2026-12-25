// Single source of truth for the curriculum.
// The sidebar, progress tracking and "next lesson" navigation are all generated from this file.
// Every lesson listed here MUST exist as `docs/<base><slug>.md`.

export interface Lesson {
  slug: string // file name without .md ('index' = overview page)
  title: string
  minutes: number // estimated reading + walkthrough time
}

export type Level = 'beginner' | 'intermediate' | 'advanced'

export interface Module {
  id: string // '01'
  level: Level
  title: string
  base: string // url base, e.g. '/modules/01-first-containers/'
  summary: string
  lab?: string // folder under labs/
  lessons: Lesson[]
}

export const levels: { id: Level; label: string; icon: string; promise: string }[] = [
  { id: 'beginner', label: 'Beginner', icon: '🌱', promise: 'Run, build, persist and connect containers with confidence.' },
  { id: 'intermediate', label: 'Intermediate', icon: '⚙️', promise: 'Compose whole environments and ship production-grade images through CI.' },
  { id: 'advanced', label: 'Advanced', icon: '🚀', promise: 'Know what happens underneath, then secure, operate and orchestrate it.' },
]

export const modules: Module[] = [
  {
    id: '00',
    level: 'beginner',
    title: 'Start Here',
    base: '/start/',
    summary: 'How the course works, installing Docker, and the mental model everything else hangs off.',
    lessons: [
      { slug: 'index', title: 'Welcome & how to learn', minutes: 8 },
      { slug: 'setup', title: 'Set up your environment', minutes: 20 },
      { slug: 'mental-model', title: 'The Docker mental model', minutes: 15 },
    ],
  },
  {
    id: '01',
    level: 'beginner',
    title: 'Your First Containers',
    base: '/modules/01-first-containers/',
    summary: 'What a container really is, and how to run, inspect and clean up after one.',
    lab: '01-first-containers',
    lessons: [
      { slug: 'index', title: 'Module overview', minutes: 3 },
      { slug: '01-what-is-a-container', title: 'What a container is (and is not)', minutes: 15 },
      { slug: '02-images-and-registries', title: 'Images, containers & registries', minutes: 15 },
      { slug: '03-docker-run', title: 'docker run, flag by flag', minutes: 20 },
      { slug: '04-inspect-and-clean-up', title: 'Lifecycle, logs, exec & cleanup', minutes: 18 },
      { slug: 'lab', title: 'Lab: run, break and explore containers', minutes: 45 },
    ],
  },
  {
    id: '02',
    level: 'beginner',
    title: 'Building Images',
    base: '/modules/02-building-images/',
    summary: 'From an empty Dockerfile to a pushed image, with a cache that works for you.',
    lab: '02-building-images',
    lessons: [
      { slug: 'index', title: 'Module overview', minutes: 3 },
      { slug: '01-first-dockerfile', title: 'Your first Dockerfile', minutes: 18 },
      { slug: '02-layers-and-cache', title: 'Layers & the build cache', minutes: 18 },
      { slug: '03-cmd-entrypoint-env', title: 'CMD, ENTRYPOINT, ENV & ARG', minutes: 18 },
      { slug: '04-tags-and-pushing', title: 'Tagging & pushing images', minutes: 15 },
      { slug: 'lab', title: 'Lab: containerize a web app', minutes: 60 },
    ],
  },
  {
    id: '03',
    level: 'beginner',
    title: 'Data & Volumes',
    base: '/modules/03-data/',
    summary: 'Where files go when a container dies, and how to keep the ones that matter.',
    lab: '03-data',
    lessons: [
      { slug: 'index', title: 'Module overview', minutes: 3 },
      { slug: '01-volumes', title: 'The writable layer & named volumes', minutes: 18 },
      { slug: '02-bind-mounts', title: 'Bind mounts, tmpfs & permissions', minutes: 18 },
      { slug: '03-databases-and-backups', title: 'Databases, backups & restores', minutes: 18 },
      { slug: 'lab', title: 'Lab: a database that survives', minutes: 60 },
    ],
  },
  {
    id: '04',
    level: 'beginner',
    title: 'Networking',
    base: '/modules/04-networking/',
    summary: 'Ports, localhost, and how containers find each other by name.',
    lab: '04-networking',
    lessons: [
      { slug: 'index', title: 'Module overview', minutes: 3 },
      { slug: '01-ports-and-localhost', title: 'Ports, localhost & publishing', minutes: 15 },
      { slug: '02-networks-and-dns', title: 'User-defined networks & DNS', minutes: 18 },
      { slug: '03-reverse-proxy', title: 'One front door: a reverse proxy', minutes: 18 },
      { slug: 'lab', title: 'Lab: wire up three containers', minutes: 60 },
    ],
  },
  {
    id: '05',
    level: 'intermediate',
    title: 'Docker Compose',
    base: '/modules/05-compose/',
    summary: 'A whole environment in one file, started with one command.',
    lab: '05-compose',
    lessons: [
      { slug: 'index', title: 'Module overview', minutes: 3 },
      { slug: '01-compose-basics', title: 'From docker run to compose.yaml', minutes: 18 },
      { slug: '02-startup-and-health', title: 'Startup order & health checks', minutes: 18 },
      { slug: '03-config-and-profiles', title: 'Config, profiles & multiple files', minutes: 20 },
      { slug: '04-dev-loop', title: 'The development loop: watch & debug', minutes: 18 },
      { slug: 'lab', title: 'Lab: a full-stack dev environment', minutes: 90 },
    ],
  },
  {
    id: '06',
    level: 'intermediate',
    title: 'Production Dockerfiles',
    base: '/modules/06-production-dockerfiles/',
    summary: 'Small, fast, non-root images that start cleanly and stop gracefully.',
    lab: '06-production-dockerfiles',
    lessons: [
      { slug: 'index', title: 'Module overview', minutes: 3 },
      { slug: '01-multi-stage', title: 'Multi-stage builds', minutes: 18 },
      { slug: '02-base-images', title: 'Choosing a base image & shrinking it', minutes: 18 },
      { slug: '03-signals-and-health', title: 'PID 1, signals & health checks', minutes: 20 },
      { slug: '04-recipes-by-language', title: 'Recipes: Node, Python, Go, Java & static sites', minutes: 22 },
      { slug: 'lab', title: 'Lab: from naive to production image', minutes: 75 },
    ],
  },
  {
    id: '07',
    level: 'intermediate',
    title: 'BuildKit & Buildx',
    base: '/modules/07-buildkit/',
    summary: 'The modern build engine: cache mounts, secrets, multi-platform and Bake.',
    lab: '07-buildkit',
    lessons: [
      { slug: 'index', title: 'Module overview', minutes: 3 },
      { slug: '01-buildkit', title: 'How BuildKit builds: graphs & cache mounts', minutes: 20 },
      { slug: '02-secrets-and-outputs', title: 'Build secrets, contexts & outputs', minutes: 18 },
      { slug: '03-multi-platform', title: 'Multi-platform images', minutes: 18 },
      { slug: '04-bake', title: 'Many images, one command: Bake', minutes: 15 },
      { slug: 'lab', title: 'Lab: faster, safer builds', minutes: 75 },
    ],
  },
  {
    id: '08',
    level: 'intermediate',
    title: 'Containers in CI/CD',
    base: '/modules/08-cicd/',
    summary: 'Test against real services, build once, tag properly, ship the same image.',
    lab: '08-cicd',
    lessons: [
      { slug: 'index', title: 'Module overview', minutes: 3 },
      { slug: '01-testing-with-containers', title: 'Testing with containers', minutes: 18 },
      { slug: '02-github-actions', title: 'Building images in GitHub Actions', minutes: 20 },
      { slug: '03-release-and-deploy', title: 'Tags, promotion & deploying to a server', minutes: 20 },
      { slug: 'lab', title: 'Lab: a build, test and release pipeline', minutes: 75 },
    ],
  },
  {
    id: '09',
    level: 'advanced',
    title: 'Container Internals',
    base: '/modules/09-internals/',
    summary: 'Namespaces, cgroups, overlay filesystems and OCI: build a container by hand.',
    lab: '09-internals',
    lessons: [
      { slug: 'index', title: 'Module overview', minutes: 3 },
      { slug: '01-namespaces', title: 'Namespaces: what a process can see', minutes: 20 },
      { slug: '02-cgroups', title: 'cgroups: what a process can use', minutes: 18 },
      { slug: '03-overlayfs-and-oci', title: 'OverlayFS & the OCI image format', minutes: 20 },
      { slug: '04-runtimes', title: 'containerd, runc & what dockerd does', minutes: 18 },
      { slug: 'lab', title: 'Lab: build a container without Docker', minutes: 90 },
    ],
  },
  {
    id: '10',
    level: 'advanced',
    title: 'Container Security',
    base: '/modules/10-security/',
    summary: 'Threat models, least privilege, secrets and a supply chain you can verify.',
    lab: '10-security',
    lessons: [
      { slug: 'index', title: 'Module overview', minutes: 3 },
      { slug: '01-threat-model', title: 'The threat model & how escapes happen', minutes: 20 },
      { slug: '02-least-privilege', title: 'Least privilege at runtime', minutes: 20 },
      { slug: '03-secrets', title: 'Secrets that stay secret', minutes: 15 },
      { slug: '04-supply-chain', title: 'Scanning, SBOMs, provenance & signing', minutes: 22 },
      { slug: 'lab', title: 'Lab: harden a container', minutes: 90 },
    ],
  },
  {
    id: '11',
    level: 'advanced',
    title: 'Operating Containers',
    base: '/modules/11-operations/',
    summary: 'Logs, limits, metrics and a calm method for debugging broken containers.',
    lab: '11-operations',
    lessons: [
      { slug: 'index', title: 'Module overview', minutes: 3 },
      { slug: '01-logging', title: 'Logs & logging drivers', minutes: 15 },
      { slug: '02-limits-and-metrics', title: 'Resource limits & metrics', minutes: 20 },
      { slug: '03-debugging', title: 'Debugging containers systematically', minutes: 22 },
      { slug: '04-reliability-and-disk', title: 'Restart policies, upgrades & disk hygiene', minutes: 18 },
      { slug: 'lab', title: 'Lab: seven broken containers', minutes: 90 },
    ],
  },
  {
    id: '12',
    level: 'advanced',
    title: 'Orchestration & Kubernetes',
    base: '/modules/12-orchestration/',
    summary: 'What changes when one host is not enough, and how much of it you need.',
    lab: '12-orchestration',
    lessons: [
      { slug: 'index', title: 'Module overview', minutes: 3 },
      { slug: '01-why-orchestrate', title: 'Why orchestrators exist (and Swarm)', minutes: 18 },
      { slug: '02-kubernetes-core', title: 'Kubernetes: pods, deployments & services', minutes: 22 },
      { slug: '03-rollouts-and-probes', title: 'Probes, rollouts & configuration', minutes: 20 },
      { slug: '04-choosing-a-platform', title: 'Compose, PaaS or Kubernetes?', minutes: 15 },
      { slug: 'lab', title: 'Lab: Kubernetes in a container', minutes: 90 },
    ],
  },
  {
    id: '13',
    level: 'advanced',
    title: 'Capstone: Dockyard',
    base: '/modules/13-capstone/',
    summary: 'Containerize, harden and ship a five-service app using everything you learned.',
    lab: '13-capstone',
    lessons: [
      { slug: 'index', title: 'Capstone overview', minutes: 5 },
      { slug: '01-design', title: 'Requirements & container design', minutes: 25 },
      { slug: '02-build', title: 'Build guide (milestones)', minutes: 30 },
      { slug: '03-ship', title: 'Ship it & production checklist', minutes: 20 },
    ],
  },
]

export const reference = {
  title: 'Reference',
  base: '/reference/',
  pages: [
    { slug: 'index', title: 'Reference home' },
    { slug: 'decision-guides', title: 'Decision guides' },
    { slug: 'cheatsheets', title: 'Cheat sheets' },
    { slug: 'troubleshooting', title: 'Troubleshooting by symptom' },
    { slug: 'glossary', title: 'Glossary' },
    { slug: 'resources', title: 'Further resources' },
  ],
}

export function lessonPath(m: Module, l: Lesson): string {
  return l.slug === 'index' ? m.base : `${m.base}${l.slug}`
}

export const allLessons = modules.flatMap((m) =>
  m.lessons.map((l) => ({ module: m, lesson: l, path: lessonPath(m, l) })),
)
