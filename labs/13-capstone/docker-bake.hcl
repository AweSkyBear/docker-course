# docker buildx bake            build both images for this machine
# docker buildx bake test       run the unit tests in a build
# docker buildx bake release    what CI pushes: two platforms, SBOM and provenance
variable "REGISTRY" { default = "dockyard" }
variable "TAG"      { default = "dev" }

group "default" { targets = ["app", "proxy"] }
group "release" { targets = ["app-release", "proxy-release"] }

target "_common" {
  context = "."
  labels = {
    "org.opencontainers.image.title"    = "Dockyard"
    "org.opencontainers.image.revision" = TAG
  }
}

target "app" {
  inherits = ["_common"]
  target   = "runtime"
  args     = { APP_VERSION = TAG }
  tags     = ["${REGISTRY}/dockyard-app:${TAG}"]
}

target "proxy" {
  inherits   = ["_common"]
  dockerfile = "proxy/Dockerfile"
  tags       = ["${REGISTRY}/dockyard-proxy:${TAG}"]
}

target "test" {
  inherits = ["_common"]
  target   = "test"
  output   = ["type=cacheonly"]
}

target "_release" {
  platforms = ["linux/amd64", "linux/arm64"]
  attest    = ["type=provenance,mode=max", "type=sbom"]
}

target "app-release" {
  inherits   = ["app", "_release"]
  cache-from = ["type=gha,scope=app"]
  cache-to   = ["type=gha,scope=app,mode=max"]
}

target "proxy-release" {
  inherits   = ["proxy", "_release"]
  cache-from = ["type=gha,scope=proxy"]
  cache-to   = ["type=gha,scope=proxy,mode=max"]
}
