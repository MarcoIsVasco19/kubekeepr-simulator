#!/usr/bin/env bash
# Assert both contexts expose node1, node2, node3, with role=egress only on node2.
set -euo pipefail

assert_nodes() {
  local ctx="$1"
  local out
  out="$(kubectl --context "$ctx" get nodes -L ckne.lab/node,role)"
  echo "$out"
  grep -q "node1" <<<"$out" || { echo "context ${ctx} is missing node1" >&2; return 1; }
  grep -q "node2" <<<"$out" || { echo "context ${ctx} is missing node2" >&2; return 1; }
  grep -q "node3" <<<"$out" || { echo "context ${ctx} is missing node3" >&2; return 1; }

  local node2_role
  node2_role="$(kubectl --context "$ctx" get nodes -l ckne.lab/node=node2 -o jsonpath='{.items[0].metadata.labels.role}')"
  if [[ "$node2_role" != "egress" ]]; then
    echo "context ${ctx} node2 role is '${node2_role}', expected egress" >&2
    return 1
  fi

  local other
  other="$(kubectl --context "$ctx" get nodes -l 'ckne.lab/node in (node1,node3)' -o jsonpath='{range .items[*]}{.metadata.labels.role}{"\n"}{end}')"
  if grep -qx "egress" <<<"$other"; then
    echo "context ${ctx} has role=egress on a node other than node2" >&2
    return 1
  fi
}

assert_nodes cluster1
assert_nodes cluster2
echo "node labels ok"
