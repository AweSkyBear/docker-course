variable "REGISTRY" {
  default = "dc07"
}

variable "TAG" {
  default = "dev"
}

# docker buildx bake
group "default" {
  targets = ["api", "worker"]
}

# Shared settings. The underscore says "not meant to be built directly".
target "_common" {
  context = "."
  labels = {
    "org.opencontainers.image.version" = TAG
  }
}

target "api" {
  inherits = ["_common"]
  target   = "api"
  tags     = ["${REGISTRY}/api:${TAG}"]
}

target "worker" {
  inherits = ["_common"]
  target   = "worker"
  tags     = ["${REGISTRY}/worker:${TAG}"]
}

# docker buildx bake artifact   -> writes ./out/api.mjs and ./out/worker.mjs
target "artifact" {
  inherits = ["_common"]
  target   = "artifact"
  output   = ["type=local,dest=out"]
}

# docker buildx bake release   -> both images for two platforms (downloads the arm64 or amd64 base as well)
target "release" {
  name     = "${svc}-release"
  matrix   = { svc = ["api", "worker"] }
  inherits = [svc]
  platforms = ["linux/amd64", "linux/arm64"]
}
