#!/usr/bin/env bash
# Shared helpers for the exam desktop. Source this from the other exam-*.sh scripts.
source "$(dirname "${BASH_SOURCE[0]}")/local-common.sh"

ROOT="$(ckne_root)"
STATE="${ROOT}/local/exam"
export CKNE_DESKTOP_PORT="${CKNE_DESKTOP_PORT:-6901}"

exam_compose() {
  docker compose -f "${ROOT}/exam/compose.yaml" "$@"
}

exam_preflight() {
  local cmd
  for cmd in curl docker kind kubectl node ssh-keygen; do
    ckne_need "$cmd"
  done
  if ! docker compose version >/dev/null 2>&1; then
    echo "the docker compose plugin is required" >&2
    return 1
  fi
  local memory
  if ! memory="$(docker info --format '{{.MemTotal}}' 2>/dev/null)"; then
    echo "Docker is not running. Start it and try again." >&2
    return 1
  fi
  if [[ ! "$CKNE_DESKTOP_PORT" =~ ^[1-9][0-9]{0,4}$ ]]; then
    echo "CKNE_DESKTOP_PORT must be a port number (got ${CKNE_DESKTOP_PORT})" >&2
    return 1
  fi
  # An "8 GB" Docker VM reports about 7.7 GiB.
  if [[ "$memory" -lt $((7 * 1024 * 1024 * 1024)) ]]; then
    echo "warning: Docker has $((memory / 1024 / 1024)) MiB of memory. The clusters and desktop need about 8 GB." >&2
  fi
}

# Succeeds when kind cluster $1 exists and context $1 points at it. A context of
# the same name for anything else is an error: seeding would delete namespaces there.
# Callers test the result, which turns off set -e in here, so failures exit explicitly.
exam_cluster_exists() {
  local name="$1" clusters expected actual
  clusters="$(kind get clusters 2>/dev/null)" || { echo "kind get clusters failed" >&2; exit 1; }
  if ! grep -qx "$name" <<<"$clusters"; then
    local context
    for context in "$name" "kind-${name}"; do
      if ckne_context_ready "$context"; then
        echo "kubectl context ${context} exists, but there is no kind cluster ${name}. Rename or delete that context first." >&2
        exit 1
      fi
    done
    return 1
  fi
  if ! ckne_context_ready "$name"; then
    if ! ckne_context_ready "kind-${name}"; then
      kind export kubeconfig --quiet --name "$name" || {
        echo "kind cluster ${name} is incomplete. Run npm run exam:down -- --clusters, then exam:up." >&2
        exit 1
      }
    fi
    kubectl config rename-context "kind-${name}" "$name" >/dev/null || exit 1
  fi
  expected="$(kind get kubeconfig --name "$name" | awk '$1 == "server:" { print $2 }')"
  actual="$(kubectl config view --minify --context "$name" -o jsonpath='{.clusters[0].cluster.server}')"
  if [[ "$expected" != "$actual" ]]; then
    echo "kubectl context ${name} points at ${actual}, not at kind cluster ${name}. Rename that context first." >&2
    exit 1
  fi
}

# New password and SSH keys. The clusters keep their own credentials.
# The old containers go first: they would keep the old secrets, and Docker Desktop
# fails to mount a file that is replaced while a container still uses it.
exam_new_secrets() {
  exam_compose down
  rm -rf "${STATE}/ssh" "${STATE}/desktop.json"
  mkdir -p "${STATE}/ssh"
  chmod 700 "$STATE" "${STATE}/ssh"
  ssh-keygen -q -t ed25519 -N '' -C candidate@base -f "${STATE}/ssh/id_ed25519"
  ssh-keygen -q -t ed25519 -N '' -C ckne1 -f "${STATE}/ssh/host_ed25519"
  chmod 600 "${STATE}"/ssh/*
  # VNC only uses the first 8 characters of a password.
  (umask 077 && node -e '
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    const { randomInt } = require("node:crypto");
    process.stdout.write(Array.from({ length: 8 }, () => chars[randomInt(62)]).join(""));
  ' > "${STATE}/vnc-password")
}

# Write the kubeconfig used inside the kind network. When it changed, the old
# containers are removed first, as in exam_new_secrets.
exam_write_kubeconfig() {
  local tmp name
  tmp="$(mktemp -d "${STATE}/tmp.XXXXXX")"
  for name in cluster1 cluster2; do
    (umask 077 && kind get kubeconfig --internal --name "$name" > "${tmp}/${name}")
    kubectl --kubeconfig "${tmp}/${name}" config rename-context "kind-${name}" "$name" >/dev/null
  done
  kubectl --kubeconfig "${tmp}/cluster1" config use-context cluster1 >/dev/null
  (umask 077 && KUBECONFIG="${tmp}/cluster1:${tmp}/cluster2" kubectl config view --flatten > "${tmp}/merged")
  if ! cmp -s "${tmp}/merged" "${STATE}/kubeconfig"; then
    exam_compose down
    mv "${tmp}/merged" "${STATE}/kubeconfig"
  fi
  rm -rf "$tmp"
}

# Docker Desktop can keep a stale view of a folder that was deleted and recreated,
# as every CI checkout does, and then says the bind source path does not exist.
# Looking the path up from the project root refreshes it. Best effort: if this
# fails, compose reports the real error.
exam_refresh_mounts() {
  docker run --rm --network none --entrypoint ls \
    --mount "type=bind,source=${ROOT},target=/lab,readonly" \
    ckne-exam-host /lab/local/workspace/opt/course /lab/local/exam/ssh >/dev/null 2>&1 || true
}

# Start the containers, wait until they are healthy, then publish desktop.json.
exam_start() {
  exam_refresh_mounts
  if ! exam_compose up -d --wait --wait-timeout 180; then
    exam_compose ps -a >&2 || true
    exam_compose logs --tail 20 >&2 || true
    echo "the exam desktop did not become healthy" >&2
    return 1
  fi
  # The healthcheck runs inside the container. This one takes the browser's path;
  # any HTTP answer will do.
  if ! curl -s -o /dev/null --max-time 5 --retry 5 --retry-delay 1 --retry-all-errors "http://127.0.0.1:${CKNE_DESKTOP_PORT}/"; then
    echo "the exam desktop is running, but does not answer on 127.0.0.1:${CKNE_DESKTOP_PORT}" >&2
    return 1
  fi
  (umask 077 && printf '{ "port": %s, "password": "%s" }\n' \
    "$CKNE_DESKTOP_PORT" "$(cat "${STATE}/vnc-password")" > "${STATE}/desktop.json.tmp")
  mv "${STATE}/desktop.json.tmp" "${STATE}/desktop.json"
}
