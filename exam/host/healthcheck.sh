#!/bin/bash
# Uses the mounted kubeconfig, so the candidate's own edits cannot break it.
set -euo pipefail
[[ -n "$(ssh-keyscan -T 2 -t ed25519 127.0.0.1 2>/dev/null)" ]]
for ctx in cluster1 cluster2; do
  kubectl --kubeconfig /run/ckne/kubeconfig --context "$ctx" --request-timeout=3s get nodes -o name
done
