#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/local-common.sh"
ckne_parse_provider "$@"

if [[ "$CKNE_PROVIDER" == "kind" ]]; then
  ckne_need kind
  kind delete cluster --name cluster1 || true
  kind delete cluster --name cluster2 || true
else
  ckne_need minikube
  minikube delete --profile=cluster1 || true
  minikube delete --profile=cluster2 || true
fi

if command -v kubectl >/dev/null 2>&1; then
  for ctx in cluster1 cluster2 kind-cluster1 kind-cluster2; do
    kubectl config delete-context "$ctx" >/dev/null 2>&1 || true
  done
fi
