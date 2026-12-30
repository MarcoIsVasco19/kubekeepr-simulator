#!/usr/bin/env bash
# Shared helpers for the local CKNE clusters. Source this from the other local-*.sh scripts.

ckne_root() {
  cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd
}

ckne_parse_provider() {
  CKNE_PROVIDER="${CKNE_PROVIDER:-kind}"
  local i=0
  local args=("$@")
  while [[ $i -lt ${#args[@]} ]]; do
    local arg="${args[$i]}"
    case "$arg" in
      --provider)
        i=$((i + 1))
        CKNE_PROVIDER="${args[$i]:?--provider needs kind or minikube}"
        ;;
      --provider=*)
        CKNE_PROVIDER="${arg#*=}"
        ;;
      *)
        echo "unknown argument: $arg" >&2
        return 2
        ;;
    esac
    i=$((i + 1))
  done
  case "$CKNE_PROVIDER" in
    kind|minikube) ;;
    *)
      echo "provider must be kind or minikube (got ${CKNE_PROVIDER})" >&2
      return 2
      ;;
  esac
}

ckne_need() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "missing required command: $1" >&2
    return 1
  fi
}

ckne_context_ready() {
  local ctx="$1"
  local contexts
  # grep -q closes the pipe early. With pipefail, kubectl can then exit 141
  # and an existing context looks missing.
  contexts="$(kubectl config get-contexts -o name 2>/dev/null || true)"
  grep -qx "$ctx" <<<"$contexts"
}

# Label nodes node1, node2, node3 in sorted name order. node2 is the egress node.
ckne_label_nodes() {
  local ctx="$1"
  local names
  names="$(kubectl --context "$ctx" get nodes -o jsonpath='{range .items[*]}{.metadata.name}{"\n"}{end}' | LC_ALL=C sort)"
  local i=1
  local name
  while IFS= read -r name; do
    [[ -z "$name" ]] && continue
    local node_alias="node${i}"
    local role="worker"
    if [[ "$node_alias" == "node2" ]]; then
      role="egress"
    fi
    kubectl --context "$ctx" label node "$name" \
      "ckne.lab/node=${node_alias}" \
      "role=${role}" \
      --overwrite >/dev/null
    i=$((i + 1))
  done <<<"$names"
  if [[ "$i" -lt 4 ]]; then
    echo "context ${ctx} has fewer than 3 nodes; tasks expect node1, node2, and node3" >&2
    return 1
  fi
}

# Present while the lab is being created or seeded. exam-up.sh reseeds when it
# finds one, so an interrupted run is never taken for a finished lab. It lives
# outside local/exam because exam:down deletes that folder.
ckne_seeding_marker() {
  mkdir -p "$(ckne_root)/local/workspace"
  echo "$(ckne_root)/local/workspace/.seeding"
}
