# ckne1: the machine a task is solved on. Reached from the desktop over SSH.
# Ubuntu packages follow the noble updates; everything else is pinned.
FROM ubuntu:noble@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09

ARG TARGETARCH
ARG KUBECTL_VERSION=v1.32.13
ARG YQ_VERSION=v4.55.1

# The base image drops man pages and replaces man with a stub. Undo both first.
RUN rm -f /etc/dpkg/dpkg.cfg.d/excludes /usr/bin/man \
 && dpkg-divert --quiet --remove --rename /usr/bin/man \
 && apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      bash-completion ca-certificates curl jq less man-db manpages nano \
      openssh-server sudo vim wget \
 && rm -rf /var/lib/apt/lists/* /etc/ssh/ssh_host_* /etc/update-motd.d/*

RUN set -eu; \
    case "$TARGETARCH" in \
      amd64) kubectl=db2ae479a63f3665d7f704ab18c0d4d4050144237980763221835b7305703c4c \
             yq=6e92be74575f4a03255b0aff9f7fcba37071a26c955387d4f62ca21ed4e190e9 ;; \
      arm64) kubectl=b1f87f196633a89208546d79bfa4e2470bda70e7bf42c4d3adb008ec208da9d1 \
             yq=69d0349df0e6b6bcedc7261d4672c09169505fbbbce277e4a20dcec8ee7580e9 ;; \
      *) echo "unsupported architecture: $TARGETARCH" >&2; exit 1 ;; \
    esac; \
    cd /usr/local/bin; \
    curl -fsSLo kubectl "https://dl.k8s.io/release/${KUBECTL_VERSION}/bin/linux/${TARGETARCH}/kubectl"; \
    curl -fsSLo yq "https://github.com/mikefarah/yq/releases/download/${YQ_VERSION}/yq_linux_${TARGETARCH}"; \
    printf '%s  kubectl\n%s  yq\n' "$kubectl" "$yq" | sha256sum -c -; \
    chmod 755 kubectl yq; \
    kubectl completion bash > /usr/share/bash-completion/completions/kubectl

COPY bashrc /tmp/bashrc
COPY inputrc /etc/inputrc
COPY sshd.conf /etc/ssh/sshd_config.d/ckne.conf
COPY entrypoint.sh /usr/local/bin/ckne-entrypoint
COPY healthcheck.sh /usr/local/bin/ckne-healthcheck

# The base image already uses uid 1000 for a user named ubuntu.
RUN userdel -r ubuntu 2>/dev/null; \
    useradd -m -u 1000 -s /bin/bash candidate \
 && echo 'candidate ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/candidate \
 && chmod 440 /etc/sudoers.d/candidate \
 && cat /tmp/bashrc >> /etc/bash.bashrc && rm /tmp/bashrc \
 && mkdir -p /run/sshd

ENV LANG=C.UTF-8
EXPOSE 22
CMD ["ckne-entrypoint"]
