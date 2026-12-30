#!/bin/bash
# Root only blocks private networks and copies the secrets, which are mode 600
# and owned by whoever ran exam:up. The desktop itself runs as candidate.
set -euo pipefail
src=/run/ckne
home=/home/candidate

# Being on another Docker network is not enough: published ports, such as a kind
# API server, accept connections from every bridge, and Docker Desktop also
# forwards host.docker.internal. The container's own subnet is more specific than
# these routes, so ckne1 and the internet stay reachable.
for net in 10.0.0.0/8 100.64.0.0/10 169.254.0.0/16 172.16.0.0/12 192.168.0.0/16; do
  ip route replace blackhole "$net"
done
# On Linux the gateway address is the host itself. A route would also drop replies
# to the browser, whose traffic Docker delivers from this address, so only refuse
# connections the desktop opens.
gateway="$(ip -4 route show default | awk '{ print $3; exit }')"
if [[ -n "$gateway" ]]; then
  iptables -F OUTPUT
  iptables -A OUTPUT -d "$gateway" -m conntrack --ctstate NEW -j REJECT
fi

install -d -o candidate -g candidate -m 700 "$home/.ssh" /run/candidate
install -o candidate -g candidate -m 600 "$src/id_ed25519" "$home/.ssh/id_ed25519"
echo "ckne1 $(cut -d' ' -f1,2 "$src/host_ed25519.pub")" > /etc/ssh/ssh_known_hosts
tigervncpasswd -f < "$src/vnc-password" > /run/candidate/vncpasswd
chown candidate:candidate /run/candidate/vncpasswd
chmod 600 /run/candidate/vncpasswd

export HOME="$home" USER=candidate LOGNAME=candidate SHELL=/bin/bash XDG_RUNTIME_DIR=/run/candidate
cd "$home"
exec setpriv --reuid candidate --regid candidate --init-groups ckne-session
