#!/usr/bin/env bash
# Install the pinned tools used by CI: cluster tools for the E2E jobs, or the
# script and workflow linters for the quality gate. Safe on GitHub-hosted Linux and
# on a self-hosted Mac or Linux runner; does not assume the tools are preinstalled.
set -euo pipefail

KIND_VERSION="v0.27.0"
KUBECTL_VERSION="v1.32.13"
MINIKUBE_VERSION="v1.39.0"
SHELLCHECK_VERSION="0.12.0"
ACTIONLINT_VERSION="1.7.12"

need="${1:-kind}"
case "$need" in
  kind|minikube|lint) ;;
  *)
    echo "usage: ci-install-tools.sh kind|minikube|lint" >&2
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

# Download a release tarball, check its SHA-256, and install one binary from it.
install_tarball_bin() {
  local url="$1" sha="$2" name="$3"
  local tmp
  tmp="$(mktemp -d)"
  curl -fsSL -o "${tmp}/release.tar.gz" "$url"
  echo "${sha}  ${tmp}/release.tar.gz" | shasum -a 256 -c - >/dev/null
  mkdir "${tmp}/out"
  tar -xzf "${tmp}/release.tar.gz" -C "${tmp}/out"
  install -m 755 "$(find "${tmp}/out" -type f -name "$name" | head -n 1)" "${bindir}/${name}"
  rm -rf "$tmp"
}

install_lint_tools() {
  local shellcheck_sha actionlint_sha shellcheck_arch
  case "${goos}-${goarch}" in
    darwin-arm64)
      shellcheck_sha="c014f7e5f766d68c9ce6f2cd322f8c2b7e531dc7ad7f008b30ec76b6d606a307"
      actionlint_sha="aba9ced2dee8d27fecca3dc7feb1a7f9a52caefa1eb46f3271ea66b6e0e6953f"
      ;;
    darwin-amd64)
      shellcheck_sha="5d7d970bb3b1f4bbc085bb832931732628969873df9e13678cd0204ab540fc65"
      actionlint_sha="5b44c3bc2255115c9b69e30efc0fecdf498fdb63c5d58e17084fd5f16324c644"
      ;;
    linux-arm64)
      shellcheck_sha="67c620344c90f87fe229844d537bc45499c9e6bb93efeb136d0ccf05b6f51aed"
      actionlint_sha="325e971b6ba9bfa504672e29be93c24981eeb1c07576d730e9f7c8805afff0c6"
      ;;
    linux-amd64)
      shellcheck_sha="11b3672390576d2dc9d7172d52d51a90f917100b07e0f840a1a96bcc6bc9294e"
      actionlint_sha="8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8"
      ;;
  esac
  shellcheck_arch="x86_64"
  if [[ "$goarch" == "arm64" ]]; then shellcheck_arch="aarch64"; fi

  # A persistent runner keeps the binaries between runs, so skip a matching one.
  if [[ "$("${bindir}/shellcheck" --version 2>/dev/null || true)" != *"version: ${SHELLCHECK_VERSION}"* ]]; then
    install_tarball_bin "https://github.com/koalaman/shellcheck/releases/download/v${SHELLCHECK_VERSION}/shellcheck-v${SHELLCHECK_VERSION}.${goos}.${shellcheck_arch}.tar.gz" "$shellcheck_sha" shellcheck
  fi
  if [[ "$("${bindir}/actionlint" -version 2>/dev/null || true)" != "${ACTIONLINT_VERSION}"* ]]; then
    install_tarball_bin "https://github.com/rhysd/actionlint/releases/download/v${ACTIONLINT_VERSION}/actionlint_${ACTIONLINT_VERSION}_${goos}_${goarch}.tar.gz" "$actionlint_sha" actionlint
  fi
}

install_cluster_tools() {
  install_bin "https://dl.k8s.io/release/${KUBECTL_VERSION}/bin/${goos}/${goarch}/kubectl" "${bindir}/kubectl"
  if [[ "$need" == "kind" ]]; then
    install_bin "https://kind.sigs.k8s.io/dl/${KIND_VERSION}/kind-${goos}-${goarch}" "${bindir}/kind"
  else
    install_bin "https://storage.googleapis.com/minikube/releases/${MINIKUBE_VERSION}/minikube-${goos}-${goarch}" "${bindir}/minikube"
  fi
}

if [[ "$need" == "lint" ]]; then
  install_lint_tools
else
  install_cluster_tools
fi

if [[ -n "${GITHUB_PATH:-}" ]]; then
  echo "$bindir" >> "$GITHUB_PATH"
  if [[ -n "$node_bin" ]]; then
    echo "$(dirname "$node_bin")" >> "$GITHUB_PATH"
  fi
fi

if [[ "$need" == "lint" ]]; then
  echo "shellcheck $(shellcheck --version | awk '/^version:/ { print $2 }')"
  echo "actionlint $(actionlint -version | head -n 1)"
  exit 0
fi

echo "kubectl $(kubectl version --client --output=yaml | awk '/gitVersion:/ { print $2; exit }')"
if [[ "$need" == "kind" ]]; then
  echo "kind $(kind version)"
else
  echo "minikube $(minikube version --short)"
fi
