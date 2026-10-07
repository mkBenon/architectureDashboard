#!/bin/sh
# Docker CLI shim for wrangler when using Podman.
#
# Podman incompatibilities handled:
#   1. Wrangler passes `--provenance=false` to `docker build`, which Podman
#      does not support — the flag is stripped.
#   2. Podman produces OCI-format images by default, but the Cloudflare
#      registry expects Docker v2s2 manifests, and wrangler pins the app to
#      the *local* image digest. Building AND pushing with `--format=docker`
#      keeps the digest stable end-to-end (otherwise the deploy fails with
#      IMAGE_REGISTRY_DOESNT_CONTAIN_IMAGE).
#
# Usage: export WRANGLER_DOCKER_BIN=$(pwd)/scripts/podman-docker-shim.sh

command="$1"

if [ "$command" = "build" ]; then
  shift
  rest=""
  for arg in "$@"; do
    case "$arg" in
      --provenance*) ;; # drop unsupported flag
      *) rest="$rest \"$arg\"" ;;
    esac
  done
  eval exec podman build --format=docker "$rest"
fi

if [ "$command" = "push" ]; then
  shift
  rest=""
  for arg in "$@"; do
    rest="$rest \"$arg\""
  done
  eval exec podman push --format=docker "$rest"
fi

args=""
for arg in "$@"; do
  args="$args \"$arg\""
done
eval exec podman "$args"
