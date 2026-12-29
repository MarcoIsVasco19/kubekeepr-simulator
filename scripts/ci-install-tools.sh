#!/usr/bin/env bash
# Install the pinned cluster tools used by CI. Safe on GitHub-hosted Linux and
# on a self-hosted Mac or Linux runner; does not assume the tools are preinstalled.
set -euo pipefail

KIND_VERSION="v0.27.0"
KUBECTL_VERSION="v1.32.13"
MINIKUBE_VERSION="v1.39.0"

need="${1:-kind}"
case "$need" in
  kind|minikube) ;;
  *)
    echo "usage: ci-install-tools.sh kind|minikube" >&2
    exit 2
    ;;
esac

os="$(uname -s)"
case "$os" in
  Linux) goos="linux" ;;
  Darwin) goos="darwin" ;;
  *)
    echo "unsupported runner OS: ${os}" >&2
    exit 1
    ;;
esac

arch="$(uname -m)"
case "$arch" in
  x86_64|amd64) goarch="amd64" ;;
  aarch64|arm64) goarch="arm64" ;;
  *)
    echo "unsupported runner architecture: ${arch}" >&2
    exit 1
    ;;
esac

bindir="${HOME}/.local/bin"
mkdir -p "$bindir"
# Capture Node before ~/.local/bin is prepended. That directory can contain a
# different node, and GITHUB_PATH always prepends, which would hide Node 22.
node_bin="$(command -v node || true)"
export PATH="${bindir}:${PATH}"

install_bin() {
  local url="$1"
  local dest="$2"
  curl -fsSL -o "$dest" "$url"
  chmod +x "$dest"
}

install_bin "https://dl.k8s.io/release/${KUBECTL_VERSION}/bin/${goos}/${goarch}/kubectl" "${bindir}/kubectl"
if [[ "$need" == "kind" ]]; then
  install_bin "https://kind.sigs.k8s.io/dl/${KIND_VERSION}/kind-${goos}-${goarch}" "${bindir}/kind"
else
  install_bin "https://storage.googleapis.com/minikube/releases/${MINIKUBE_VERSION}/minikube-${goos}-${goarch}" "${bindir}/minikube"
fi

if [[ -n "${GITHUB_PATH:-}" ]]; then
  echo "$bindir" >> "$GITHUB_PATH"
  if [[ -n "$node_bin" ]]; then
    echo "$(dirname "$node_bin")" >> "$GITHUB_PATH"
  fi
fi

echo "kubectl $(kubectl version --client --output=yaml | awk '/gitVersion:/ { print $2; exit }')"
if [[ "$need" == "kind" ]]; then
  echo "kind $(kind version)"
else
  echo "minikube $(minikube version --short)"
fi
