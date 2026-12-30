#!/bin/sh
# Electron's sandbox needs user namespaces or a setuid helper. Docker's default
# seccomp profile and no-new-privileges block both, so VSCodium runs without its
# own sandbox. The unprivileged container is the boundary; do not open untrusted
# workspaces in it.
exec /usr/bin/codium --no-sandbox --disable-gpu --password-store=basic "$@"
