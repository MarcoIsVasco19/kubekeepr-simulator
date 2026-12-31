#!/usr/bin/env bash
# Set up KubeKeepr and start it. Works from a clone, or piped into bash, in which
# case it clones into ./kubekeepr-simulator first. Installs npm packages only: missing
# system tools are listed, never installed. Keep it compatible with bash 3.2.
set -euo pipefail

REPO_URL="https://github.com/MarcoIsVasco19/kubekeepr-simulator.git"
CLONE_DIR="kubekeepr-simulator"

usage() {
  cat <<'USAGE'
usage: install.sh [--simulator]

  (no option)   Set up the exam desktop. Needs Node 22+, Docker, kind and kubectl.
  --simulator   Set up the browser simulator only. Needs Node 22+.
USAGE
}

is_project() {
  [[ -f "$1/package.json" && -f "$1/scripts/exam-up.sh" ]]
}

# Print the project folder this script belongs to, or nothing when it was piped.
own_project() {
  local source="${BASH_SOURCE[0]:-}" root
  [[ -f "$source" ]] || return 0
  root="$(cd "$(dirname "$source")/.." && pwd)"
  if is_project "$root"; then
    echo "$root"
  fi
}

missing=()
need() {
  command -v "$1" >/dev/null 2>&1 || missing+=("$1: $2")
}

check_tools() {
  local simulator="$1" cloning="$2" major
  if command -v node >/dev/null 2>&1; then
    major="$(node -p 'process.versions.node.split(".")[0]')"
    [[ "$major" -ge 22 ]] || missing+=("node 22 or newer (found $(node -v)): https://nodejs.org/en/download")
  else
    missing+=("node 22 or newer: https://nodejs.org/en/download")
  fi
  need npm "https://nodejs.org/en/download"
  if [[ "$cloning" == true ]]; then
    need git "https://git-scm.com/downloads"
  fi
  if [[ "$simulator" == false ]]; then
    need docker "https://docs.docker.com/get-docker/"
    need kind "https://kind.sigs.k8s.io/docs/user/quick-start/#installation"
    need kubectl "https://kubernetes.io/docs/tasks/tools/"
    need curl "https://curl.se/download.html"
    need ssh-keygen "part of OpenSSH, https://www.openssh.com/portable.html"
  fi
  [[ ${#missing[@]} -eq 0 ]] && return 0

  echo "Missing:" >&2
  printf '  - %s\n' "${missing[@]}" >&2
  echo "Install these and run this script again." >&2
  if [[ "$simulator" == false ]]; then
    echo "To practice without Docker and Kubernetes tools, add --simulator." >&2
  fi
  return 1
}

# npm run dev always uses port 8080. Check first, so a second run stops before it
# replaces node_modules under a running app. Each address is tried on its own:
# macOS lets 0.0.0.0 bind while another app holds 127.0.0.1, and localhost can
# also mean ::1. Other errors, such as no IPv6 on this machine, do not count.
check_port() {
  node -e '
    const { createServer } = require("node:net");
    const tryNext = ([host, ...rest]) => {
      if (!host) return;
      const server = createServer();
      server.once("error", (error) => {
        if (error.code === "EADDRINUSE") process.exit(1);
        tryNext(rest);
      });
      server.listen(8080, host, () => server.close(() => tryNext(rest)));
    };
    tryNext(["0.0.0.0", "127.0.0.1", "::1"]);
  ' && return 0
  echo "Port 8080 is in use. If KubeKeepr is already running, open http://localhost:8080." >&2
  echo "Otherwise stop whatever uses that port and run this script again." >&2
  return 1
}

main() {
  local simulator=false root cloning=false
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --simulator) simulator=true ;;
      -h|--help) usage; return 0 ;;
      *) usage >&2; return 2 ;;
    esac
    shift
  done

  root="$(own_project)"
  if [[ -z "$root" ]]; then
    root="${PWD}/${CLONE_DIR}"
    if is_project "$root"; then
      echo "Using the existing copy in ${root} (not updated)"
    elif [[ -e "$root" ]]; then
      echo "${root} exists, but is not KubeKeepr. Move it or run this from another folder." >&2
      return 1
    else
      cloning=true
    fi
  fi

  check_tools "$simulator" "$cloning"
  check_port

  if [[ "$cloning" == true ]]; then
    git clone "$REPO_URL" "$root"
  fi
  cd "$root"

  echo "Installing npm packages"
  # Not npm install: that can rewrite package-lock.json in the clone.
  npm ci --no-audit --no-fund

  if [[ "$simulator" == false ]]; then
    npm run exam:up
  fi

  echo
  echo "Starting the app. Open the Local address shown below. Ctrl+C stops it."
  echo "To start it again later: cd \"${root}\" && npm run dev"
  exec npm run dev
}

# Last line on purpose: a download that is cut off runs nothing.
main "$@"
