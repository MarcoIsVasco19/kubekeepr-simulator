#!/usr/bin/env bash
# Remove the exam desktop and its secrets. --clusters also deletes the kind clusters.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/exam-common.sh"
clusters=false
case "$*" in
  "") ;;
  --clusters) clusters=true ;;
  *)
    echo "usage: exam-down.sh [--clusters]" >&2
    exit 2
    ;;
esac

ckne_need docker
exam_compose down
rm -rf "$STATE"
if [[ "$clusters" == true ]]; then
  bash "${ROOT}/scripts/local-down.sh" --provider kind
fi
