#!/usr/bin/env bash
# Fail early when a cluster job lands on a runner without a usable Docker daemon.
# On macOS the runner often cannot see Docker Desktop's default socket, so this
# script also tries the sockets Docker Desktop, Colima, and OrbStack publish.
set -euo pipefail

for prefix in /opt/homebrew /usr/local; do
  if [[ -d "$prefix/bin" ]]; then
    PATH="$prefix/bin:$PATH"
  fi
done
export PATH

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is required for kind and minikube CI jobs, but docker is not on PATH." >&2
  echo "Install Docker on this runner, then re-run the workflow." >&2
  exit 1
fi

docker_ready() {
  docker info >/dev/null 2>&1
}

use_socket() {
  local sock="$1"
  if [[ -S "$sock" ]]; then
    export DOCKER_HOST="unix://${sock}"
    if docker_ready; then
      echo "Using Docker socket ${sock}"
      if [[ -n "${GITHUB_ENV:-}" ]]; then
        echo "DOCKER_HOST=${DOCKER_HOST}" >> "$GITHUB_ENV"
      fi
      return 0
    fi
  fi
  return 1
}

if ! docker_ready; then
  if [[ "$(uname -s)" == Darwin && -d /Applications/Docker.app ]]; then
    echo "Docker daemon is not reachable; starting Docker Desktop."
    open -ga Docker || true
    for _ in $(seq 1 45); do
      if docker_ready; then
        break
      fi
      sleep 2
    done
  fi
fi

if ! docker_ready; then
  for sock in \
    /var/run/docker.sock \
    "${HOME}/.docker/run/docker.sock" \
    "${HOME}/.docker/desktop/docker.sock" \
    "${HOME}/.colima/default/docker.sock" \
    "${HOME}/.orbstack/run/docker.sock"
  do
    if use_socket "$sock"; then
      break
    fi
  done
fi

if ! docker_ready; then
  echo "Docker is installed, but the daemon is not reachable." >&2
  echo "Start Docker and make sure the runner user can run docker info." >&2
  echo "docker context: $(docker context show 2>/dev/null || echo unknown)" >&2
  echo "DOCKER_HOST=${DOCKER_HOST:-unset}" >&2
  docker info >&2 || true
  exit 1
fi

echo "Docker is available: $(docker version --format '{{.Server.Version}}')"
