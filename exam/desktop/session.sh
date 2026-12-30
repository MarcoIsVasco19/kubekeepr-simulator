#!/bin/bash
# X/VNC server, WebSocket bridge and Xfce, all as candidate.
set -euo pipefail
export DISPLAY=:1 NO_AT_BRIDGE=1
rm -f /tmp/.X1-lock /tmp/.X11-unix/X1 # left behind when the container restarts

# Everyone arrives through websockify on loopback, so the per-address blacklist
# could only ever lock out the candidate.
Xtigervnc :1 -localhost -rfbport 5901 -SecurityTypes VncAuth -rfbauth "$XDG_RUNTIME_DIR/vncpasswd" \
  -UseBlacklist=0 -geometry 1440x900 -depth 24 -desktop "CKNE exam" &
xvnc=$!
until [[ -S /tmp/.X11-unix/X1 ]]; do
  kill -0 "$xvnc"
  sleep 0.1
done

websockify 6901 127.0.0.1:5901 &
bridge=$!

# Logging out of Xfce gives a fresh session instead of an empty screen.
while true; do
  dbus-run-session -- xfce4-session || true
  sleep 1
done &

# Either one stopping means the desktop is gone: let Docker restart it.
wait -n "$xvnc" "$bridge" || true
exit 1
