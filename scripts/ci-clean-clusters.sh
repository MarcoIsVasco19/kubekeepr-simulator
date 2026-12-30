#!/usr/bin/env bash
# Best-effort cleanup for a persistent runner. Missing tools are not an error:
# a failed earlier step may not have installed them yet.
set -euo pipefail

for prefix in /opt/homebrew /usr/local; do
  if [[ -d "$prefix/bin" ]]; then
    PATH="$prefix/bin:$PATH"
  fi
done
export PATH="${HOME}/.local/bin:${PATH}"

# The exam host sits on kind's network, so it goes before the clusters.
if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  docker compose -p ckne-exam down --remove-orphans >/dev/null 2>&1 || true
fi

if command -v kind >/dev/null 2>&1; then
  kind delete cluster --name cluster1 >/dev/null 2>&1 || true
  kind delete cluster --name cluster2 >/dev/null 2>&1 || true
fi

if command -v minikube >/dev/null 2>&1; then
  minikube delete --profile=cluster1 >/dev/null 2>&1 || true
  minikube delete --profile=cluster2 >/dev/null 2>&1 || true
fi

if command -v kubectl >/dev/null 2>&1; then
  for ctx in cluster1 cluster2 kind-cluster1 kind-cluster2; do
    kubectl config delete-context "$ctx" >/dev/null 2>&1 || true
  done
fi

if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  leftovers="$(
    {
      docker ps -aq --filter label=io.x-k8s.kind.cluster=cluster1 || true
      docker ps -aq --filter label=io.x-k8s.kind.cluster=cluster2 || true
      # Anchored names only. A substring filter would also match unrelated containers.
      docker ps -aq --filter 'name=^/?cluster1$' || true
      docker ps -aq --filter 'name=^/?cluster2$' || true
    } | awk 'NF && !seen[$0]++'
  )"
  if [[ -n "$leftovers" ]]; then
    # shellcheck disable=SC2086
    docker rm -f $leftovers >/dev/null 2>&1 || true
  fi
fi

echo "cluster cleanup finished"
