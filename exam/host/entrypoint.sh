#!/bin/bash
# The mounted files are mode 600 and owned by whoever ran exam:up, so copy them
# to where sshd and kubectl accept them.
set -euo pipefail
src=/run/ckne

install -m 600 "$src/host_ed25519" /etc/ssh/ckne_host_ed25519
install -d -o candidate -g candidate -m 700 /home/candidate/.ssh /home/candidate/.kube
install -o candidate -g candidate -m 600 "$src/id_ed25519.pub" /home/candidate/.ssh/authorized_keys
install -d -m 700 /root/.kube
# A restarted container keeps the candidate's own kubeconfig changes.
[[ -e /home/candidate/.kube/config ]] ||
  install -o candidate -g candidate -m 600 "$src/kubeconfig" /home/candidate/.kube/config
[[ -e /root/.kube/config ]] || install -m 600 "$src/kubeconfig" /root/.kube/config

exec /usr/sbin/sshd -D -e
