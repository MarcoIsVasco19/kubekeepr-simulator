# base: the remote desktop. It has no kubectl; tasks are solved over `ssh ckne1`.
# Ubuntu packages follow the noble updates; everything else is pinned.
FROM ubuntu:noble@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09

ARG TARGETARCH
ARG FIREFOX_VERSION=153.9.0esr~build1
ARG VSCODIUM_VERSION=1.143.17232

RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      adwaita-icon-theme ca-certificates curl dbus-bin dbus-daemon \
      dbus-x11 elementary-xfce-icon-theme fonts-dejavu-core fonts-liberation \
      greybird-gtk-theme iproute2 iptables less librsvg2-common mousepad nano openssh-client \
      tigervnc-standalone-server tigervnc-tools vim-tiny websockify \
      xfce4-panel xfce4-session xfce4-settings xfce4-terminal xfconf xfdesktop4 xfwm4 \
 && rm -rf /var/lib/apt/lists/*

# Ubuntu's firefox package only installs the snap, so use Mozilla's build.
RUN set -eu; \
    case "$TARGETARCH" in \
      amd64) firefox_build=29415b408ad68558ecf4dc0726f2539a \
             firefox=e021b1d30e3f6ec584c39a468d6ad79ba391d8c221e7e4de6db371e7ce660a8e \
             codium=988330df203f4d2dbfb9ee0052a0356a27af7c0a2a7ff606424c531ae4a7b538 ;; \
      arm64) firefox_build=82a456dd4e307678e6fc6625c811e603 \
             firefox=0c568107b6cc5224e326f61afb38eaceda41cd7baf9400b8d758f1558fba8083 \
             codium=7b0c60ea1592287d44669a63ac09092790f05bbd119e3bccc3f94d7722dcef79 ;; \
      *) echo "unsupported architecture: $TARGETARCH" >&2; exit 1 ;; \
    esac; \
    mkdir /tmp/deb; cd /tmp/deb; \
    curl -fsSLo firefox.deb "https://packages.mozilla.org/apt/pool/mozilla/firefox-esr_${FIREFOX_VERSION}_${TARGETARCH}_${firefox_build}.deb"; \
    curl -fsSLo codium.deb "https://github.com/VSCodium/vscodium/releases/download/${VSCODIUM_VERSION}/codium_${VSCODIUM_VERSION}_${TARGETARCH}.deb"; \
    printf '%s  firefox.deb\n%s  codium.deb\n' "$firefox" "$codium" | sha256sum -c -; \
    apt-get update; \
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ./firefox.deb ./codium.deb; \
    apt-get purge -y curl; \
    rm -rf /tmp/deb /var/lib/apt/lists/*

COPY etc/ /etc/
COPY docs.html /usr/share/ckne/docs.html
COPY bashrc /tmp/bashrc
COPY entrypoint.sh /usr/local/bin/ckne-entrypoint
COPY session.sh /usr/local/bin/ckne-session
COPY healthcheck.py /usr/local/bin/ckne-healthcheck
COPY codium.sh /usr/local/bin/codium

# The base image already uses uid 1000 for a user named ubuntu.
RUN userdel -r ubuntu 2>/dev/null; \
    useradd -m -u 1000 -s /bin/bash candidate \
 && cat /tmp/bashrc >> /etc/bash.bashrc && rm /tmp/bashrc \
 && sed -i 's#^Exec=/usr/share/codium/codium#Exec=/usr/local/bin/codium#' /usr/share/applications/com.visualstudio.CodeOSS*.desktop \
 && mkdir -m 1777 /tmp/.X11-unix /tmp/.ICE-unix
COPY --chown=candidate:candidate home/ /home/candidate/

ENV LANG=C.UTF-8
EXPOSE 6901
CMD ["ckne-entrypoint"]
