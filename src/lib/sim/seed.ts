import type { KubeObject, Shell } from "./model.ts";
import { NODE_ALIAS_LABEL } from "./nodes.ts";

const COREFILE = `.:53 {
    errors
    health
    ready
    kubernetes cluster.local in-addr.arpa ip6.arpa {
       pods insecure
       fallthrough in-addr.arpa ip6.arpa
    }
    forward . 1.1.1.1
    cache 30
    loop
    reload
    loadbalance
}
`;

const TLS_CRT = `-----BEGIN CERTIFICATE-----
CKNELAB-SHOP-CERT
-----END CERTIFICATE-----
`;

const TLS_KEY = `-----BEGIN PRIVATE KEY-----
CKNELAB-SHOP-KEY
-----END PRIVATE KEY-----
`;

function ns(name: string): KubeObject {
  return { apiVersion: "v1", kind: "Namespace", metadata: { name } };
}

function pod(namespace: string, name: string, labels: Record<string, string>, port: number, ip: string, node: string): KubeObject {
  return {
    apiVersion: "v1",
    kind: "Pod",
    metadata: { name, namespace, labels },
    spec: { nodeName: node, containers: [{ name: "app", image: `${name}:1`, ports: [{ containerPort: port }] }] },
    status: { phase: "Running", podIP: ip },
  };
}

function deploy(
  namespace: string,
  name: string,
  app: string,
  port: number,
  probe?: { path: string; port: number },
): KubeObject {
  const container: Record<string, unknown> = {
    name: "app",
    image: `${name}:1`,
    ports: [{ containerPort: port }],
  };
  if (probe) {
    container.readinessProbe = { httpGet: { path: probe.path, port: probe.port } };
  }
  return {
    apiVersion: "apps/v1",
    kind: "Deployment",
    metadata: { name, namespace, labels: { app } },
    spec: {
      replicas: 1,
      selector: { matchLabels: { app } },
      template: {
        metadata: { labels: { app } },
        spec: { containers: [container] },
      },
    },
    status: { readyReplicas: 1 },
  };
}

function svc(
  namespace: string,
  name: string,
  selector: Record<string, string> | null,
  port: number,
  targetPort: number | string,
  clusterIP: string,
  type = "ClusterIP",
): KubeObject {
  const spec: Record<string, unknown> = {
    type,
    clusterIP,
    ports: [{ port, targetPort, protocol: "TCP" }],
  };
  if (selector) spec.selector = selector;
  return {
    apiVersion: "v1",
    kind: "Service",
    metadata: { name, namespace },
    spec,
  };
}

function ciliumNode(name: string, cidr: string, role: string): KubeObject {
  return {
    apiVersion: "cilium.io/v2",
    kind: "CiliumNode",
    metadata: {
      name,
      labels: {
        [NODE_ALIAS_LABEL]: name,
        "kubernetes.io/hostname": name,
        role,
      },
    },
    spec: { ipam: { podCIDRs: [cidr] } },
  };
}

function ciliumConfig(data: Record<string, string>): KubeObject {
  return {
    apiVersion: "v1",
    kind: "ConfigMap",
    metadata: { name: "cilium-config", namespace: "kube-system" },
    data,
  };
}

function baseCluster(podCidrWrong: boolean): KubeObject[] {
  return [
    ns("default"),
    ns("kube-system"),
    ns("shop"),
    ns("telco"),
    ns("netops"),
    ns("pay"),
    ns("edge"),
    ns("ai"),
    ns("expose"),
    ns("payments"),
    ns("legacy"),
    {
      apiVersion: "v1",
      kind: "Node",
      metadata: {
        name: "node1",
        labels: { "kubernetes.io/hostname": "node1", [NODE_ALIAS_LABEL]: "node1", role: "worker" },
      },
      spec: { podCIDR: "10.244.1.0/24" },
      status: { conditions: [{ type: "Ready", status: "True" }] },
    },
    {
      apiVersion: "v1",
      kind: "Node",
      metadata: {
        name: "node2",
        labels: { "kubernetes.io/hostname": "node2", [NODE_ALIAS_LABEL]: "node2", role: "egress" },
      },
      spec: { podCIDR: podCidrWrong ? "10.99.2.0/24" : "10.244.2.0/24" },
      status: { conditions: [{ type: "Ready", status: "True" }] },
    },
    {
      apiVersion: "v1",
      kind: "Node",
      metadata: {
        name: "node3",
        labels: { "kubernetes.io/hostname": "node3", [NODE_ALIAS_LABEL]: "node3", role: "worker" },
      },
      spec: { podCIDR: "10.244.3.0/24" },
      status: { conditions: [{ type: "Ready", status: "True" }] },
    },
    ciliumNode("node1", "10.244.1.0/24", "worker"),
    ciliumNode("node2", podCidrWrong ? "10.99.2.0/24" : "10.244.2.0/24", "egress"),
    ciliumNode("node3", "10.244.3.0/24", "worker"),
    {
      apiVersion: "crd.projectcalico.org/v1",
      kind: "IPPool",
      metadata: { name: "default-ipv4-ippool" },
      spec: {
        cidr: "172.16.0.0/16",
        natOutgoing: false,
        ipipMode: "Always",
        vxlanMode: "Never",
      },
    },
    {
      apiVersion: "v1",
      kind: "ConfigMap",
      metadata: { name: "coredns", namespace: "kube-system" },
      data: { Corefile: COREFILE },
    },
    svc("kube-system", "kube-dns", { "k8s-app": "kube-dns" }, 53, 53, "10.96.0.10"),
    pod("kube-system", "coredns-7db", { "k8s-app": "kube-dns" }, 53, "10.244.1.8", "node1"),
    pod("kube-system", "cilium-n1", { "k8s-app": "cilium" }, 9965, "172.18.0.11", "node1"),
    {
      apiVersion: "v1",
      kind: "Pod",
      metadata: { name: "upf", namespace: "telco", labels: { app: "upf" } },
      spec: {
        nodeName: "node1",
        containers: [{ name: "upf", image: "upf:1", ports: [{ containerPort: 8805 }] }],
      },
      status: { phase: "Running", podIP: "10.244.1.40" },
    },
    deploy("shop", "catalog", "catalog", 8080),
    pod("shop", "catalog-7d4f", { app: "catalog" }, 8080, "10.244.1.21", "node1"),
    deploy("shop", "frontend", "frontend", 8080),
    pod("shop", "frontend-5c8b", { app: "frontend" }, 8080, "10.244.1.22", "node1"),
    deploy("shop", "api", "api", 8080),
    pod("shop", "api-9aa1", { app: "api" }, 8080, "10.244.2.15", "node2"),
    deploy("shop", "inventory", "inventory", 8080),
    pod("shop", "inventory-1c2d", { app: "inventory" }, 8080, "10.244.1.30", "node1"),
    svc("shop", "inventory", { app: "inventory" }, 80, 8080, "10.96.14.9"),
    deploy("shop", "recommendations", "recommendations", 8080, { path: "/health", port: 8080 }),
    pod("shop", "recommendations-44a", { app: "recommendations" }, 8080, "10.244.3.12", "node3"),
    svc("shop", "recommendations", { app: "recommendations" }, 80, 80, "10.96.22.7"),
    deploy("pay", "payment-api", "payment-api", 8443),
    pod("pay", "payment-api-88c", { app: "payment-api" }, 8443, "10.244.2.20", "node2"),
    svc("pay", "payments", { app: "payments" }, 8443, 80, "10.96.18.4"),
    deploy("pay", "checkout", "checkout", 8080, { path: "/healthz", port: 9090 }),
    pod("pay", "checkout-61ab", { app: "checkout" }, 8080, "10.244.1.50", "node1"),
    deploy("edge", "storefront", "storefront", 8080),
    pod("edge", "storefront-20e", { app: "storefront" }, 8080, "10.244.1.60", "node1"),
    svc("edge", "storefront", { app: "storefront" }, 8080, 8080, "10.96.12.3"),
    {
      apiVersion: "gateway.networking.k8s.io/v1",
      kind: "GatewayClass",
      metadata: { name: "cilium" },
      spec: { controllerName: "io.cilium/gateway-controller" },
    },
    deploy("ai", "vllm", "vllm", 8000),
    pod("ai", "vllm-0", { app: "vllm" }, 8000, "10.244.3.40", "node3"),
    {
      apiVersion: "gateway.networking.k8s.io/v1",
      kind: "Gateway",
      metadata: { name: "inference-gw", namespace: "ai" },
      spec: {
        gatewayClassName: "cilium",
        listeners: [{ name: "http", protocol: "HTTP", port: 80, hostname: "llm.example.com" }],
      },
    },
    deploy("expose", "web", "web", 80),
    pod("expose", "web-1", { app: "web" }, 80, "10.244.1.70", "node1"),
    svc("expose", "web", { app: "web" }, 80, 80, "10.96.30.2"),
    deploy("payments", "payments", "payments", 8080),
    pod("payments", "payments-3f", { app: "payments" }, 8080, "10.244.2.30", "node2"),
    deploy("payments", "ledger", "ledger", 8443),
    pod("payments", "ledger-2a", { app: "ledger" }, 8443, "10.244.2.31", "node2"),
  ];
}

export function createShell(): Shell {
  const cluster1 = baseCluster(true);
  cluster1.push(
    ciliumConfig({
      "kube-proxy-replacement": "false",
      "enable-bpf-masquerade": "false",
      "enable-wireguard": "false",
      "hubble-metrics-server": "",
      "hubble-metrics": "",
      "cluster-name": "",
      "cluster-id": "0",
      "routing-mode": "tunnel",
    }),
  );

  const cluster2Objects: KubeObject[] = [
    ns("default"),
    ns("kube-system"),
    ns("shop"),
    {
      apiVersion: "v1",
      kind: "Node",
      metadata: { name: "node1", labels: { "kubernetes.io/hostname": "node1", [NODE_ALIAS_LABEL]: "node1" } },
      spec: { podCIDR: "10.244.1.0/24" },
      status: { conditions: [{ type: "Ready", status: "True" }] },
    },
    {
      apiVersion: "crd.projectcalico.org/v1",
      kind: "IPPool",
      metadata: { name: "default-ipv4-ippool" },
      spec: { cidr: "10.244.0.0/16", natOutgoing: true, ipipMode: "Never", vxlanMode: "Always" },
    },
    ciliumConfig({
      "kube-proxy-replacement": "true",
      "enable-bpf-masquerade": "true",
      "enable-wireguard": "false",
      "cluster-name": "",
      "cluster-id": "0",
    }),
  ];

  return {
    aliases: { k: "kubectl" },
    heredoc: null,
    world: {
      contexts: ["cluster1", "cluster2"],
      current: "cluster1",
      cwd: "/home/candidate",
      clusters: {
        cluster1: { objects: cluster1, ipSeq: 40 },
        cluster2: { objects: cluster2Objects, ipSeq: 10 },
      },
      files: {
        "/opt/course/README.txt": `CKNE Lab workstation

kubectl is installed. k is aliased to kubectl.
Contexts: cluster1 (current), cluster2.
Nodes are labeled ckne.lab/node=node1|node2|node3. Repair a bad pod CIDR on CiliumNode, not Node.spec.podCIDR.
Local cluster mode writes this tree to local/workspace/opt/course/.

Write manifests with a heredoc, then apply them:

  cat > /tmp/net.yaml <<'EOF'
  apiVersion: v1
  kind: Namespace
  metadata:
    name: demo
  EOF
  kubectl apply -f /tmp/net.yaml

Or pipe the manifest on stdin:

  kubectl apply -f - <<'EOF'
  ...
  EOF

kubectl edit <kind> <name> opens the manifest. Write, then close.
Packet captures and traces for each task live under /opt/course/<n>/.
`,
        "/opt/course/3/ip-route.txt": `default via 172.18.0.1 dev eth0
10.244.1.0/24 dev cilium_host scope link
10.99.2.0/24 via 172.18.0.12 dev eth0
10.244.3.0/24 via 172.18.0.13 dev eth0
172.18.0.0/16 dev eth0 proto kernel scope link src 172.18.0.11

# CiliumNode node2 spec.ipam.podCIDRs is 10.99.2.0/24.
# The cluster pod CIDR is 10.244.0.0/16. node1=10.244.1.0/24 node3=10.244.3.0/24.
# Node.spec.podCIDR is immutable. Cross-node traffic to 10.244.2.15 is blackholed.
`,
        "/opt/course/3/tcpdump.txt": `tcpdump -ni eth0 host 10.244.2.15
12:01:01.221 IP 10.244.1.22 > 10.244.2.15: ICMP echo request, id 1, seq 1
12:01:01.222 IP 172.18.0.11 > 172.18.0.12: ICMP host 10.244.2.15 unreachable - admin prohibited
12:01:02.240 IP 10.244.1.22 > 10.244.2.15: ICMP echo request, id 1, seq 2
0 packets returned. ARP for 10.244.2.15 never resolved on node1.
ip route get 10.244.2.15 follows 10.99.2.0/24 toward node2, which does not own 10.244.2.0/24.
`,
        "/opt/course/18/tls.crt": TLS_CRT,
        "/opt/course/18/tls.key": TLS_KEY,
        "/opt/course/19/hubble.txt": `hubble observe --namespace shop
12:11:02 flow frontend:53422 -> kube-dns:53 udp DROPPED policy-deny
12:11:03 flow frontend:40210 -> api:8080 tcp FORWARDED HTTP GET /healthz 200
12:14:40 hubble metrics server: disabled
12:14:40 hubble-metrics: ""
Drops are visible in the CLI only. Prometheus has no hubble series.
`,
        "/opt/course/20/trace.txt": `trace shop/frontend -> shop/recommendations
span client GET /recommend                     812ms  status ERROR
span dns recommendations.shop.svc.cluster.local  4ms  A 10.96.22.7
span tcp connect 10.96.22.7:80                  6ms  ok
span upstream 10.244.3.12:80                   790ms  connection refused
note  endpoint port is 80; container log says listening on :8080
note  during the retry window the pod flipped NotReady
      readiness probe GET /health -> 404
      app serves readiness at GET /ready
`,
        "/opt/course/20/envoy.log": `[2026-12-01T12:04:11Z] "GET /recommend HTTP/1.1" 503 UC 0 87 upstream 10.244.3.12:80 connection refused
[2026-12-01T12:04:12Z] upstream recommendations reset, endpoint not ready (probe /health 404)
[2026-12-01T12:04:18Z] "GET /recommend HTTP/1.1" 503 UC
`,
      },
    },
  };
}

export function workstationFiles(): Record<string, string> {
  return createShell().world.files;
}
