#!/bin/sh
# Walk a `docker save` archive: index -> manifest -> config + layers, verifying every digest.
set -eu
TAR=${1:-/root/image.tar}
DIR=$(mktemp -d)
trap 'rm -rf "$DIR"' EXIT
tar -xf "$TAR" -C "$DIR"
cd "$DIR"

blob() { echo "blobs/$(echo "$1" | tr : /)"; }
short() { echo "$1" | cut -c1-19; }
verify() { # the file name must be the hash of the file content
  [ "sha256:$(sha256sum "$(blob "$1")" | cut -d' ' -f1)" = "$1" ] || { echo "CORRUPT $1" >&2; exit 1; }
}

[ -f index.json ] || { echo "no index.json: not an OCI layout (Docker older than 25?)" >&2; exit 1; }
echo "top level:      $(ls | tr '\n' ' ')"

digest=$(jq -r '.manifests[0].digest' index.json)
# With the containerd image store there can be a multi-platform index in between.
while verify "$digest"; [ "$(jq 'has("manifests")' "$(blob "$digest")")" = true ]; do
  echo "index           $(short "$digest")  platforms: $(jq -r '[.manifests[].platform | select(.os != "unknown") | .architecture + (.variant // "")] | join(" ")' "$(blob "$digest")")"
  next=
  for d in $(jq -r '.manifests[] | select(.platform.os != "unknown") | .digest' "$(blob "$digest")"); do
    if [ -f "$(blob "$d")" ]; then next=$d; break; fi # only your platform was downloaded
  done
  [ -n "$next" ] || { echo "no manifest in the archive" >&2; exit 1; }
  digest=$next
done

m=$(blob "$digest")
config=$(jq -r .config.digest "$m")
verify "$config"
c=$(blob "$config")
echo "manifest        $(short "$digest")"
echo "config          $(short "$config")  $(jq -r '.os + "/" + .architecture' "$c")  Cmd=$(jq -c .config.Cmd "$c")"

i=0
for layer in $(jq -r '.layers[].digest' "$m"); do
  verify "$layer"
  f=$(blob "$layer")
  diffid=$(jq -r ".rootfs.diff_ids[$i]" "$c")
  if gzip -t "$f" 2>/dev/null; then
    kind=gzip
    actual=sha256:$(gzip -dc "$f" | sha256sum | cut -d' ' -f1)
  else
    kind=tar
    actual=$layer
  fi
  echo "layer $i         $(short "$layer")  $(wc -c <"$f") bytes ($kind)"
  echo "  diffID        $(short "$diffid")  $([ "$actual" = "$diffid" ] && echo "= sha256 of the uncompressed tar" || echo MISMATCH)"
  i=$((i + 1))
done
echo "all digests verified"
