import type { KubeObject, Shell } from "../sim/model.ts";
import { asArray, asRecord, findObject, portEqual } from "../sim/model.ts";
import { NODE_ALIAS_LABEL } from "../sim/nodes.ts";
import { LAB_TLS_CRT } from "../sim/tls.ts";

const LOCAL_FILES =
  "Local cluster mode: the same files are under local/workspace/opt/course/ (the simulator path without the leading slash).";

export type DomainId = "cni" | "svc" | "adv" | "sec" | "obs";

export type Check = { label: string; ok: boolean };

export type DocLink = { name: string; url: string };

export type Question = {
  id: string;
  n: number;
  title: string;
  domain: DomainId;
  weight: number;
  context: string;
  /** Namespaces the task works in. Empty when it only changes cluster-scoped objects. */
  namespaces: string[];
  /** Documentation shown above the task. The desktop's Firefox policy has to allow every URL. */
  concepts: DocLink[];
  prompt: string;
  solution: string;
  grade: (shell: Shell) => Check[];
};

export const DOMAINS: { id: DomainId; name: string; weight: number }[] = [
  { id: "cni", name: "Core Infrastructure and CNI", weight: 15 },
  { id: "svc", name: "Service Networking and DNS", weight: 25 },
  { id: "adv", name: "Advanced Traffic Management", weight: 20 },
  { id: "sec", name: "Network Security and Policy", weight: 25 },
  { id: "obs", name: "Observability", weight: 15 },
];

const K8S = "https://kubernetes.io/docs";
const CILIUM = "https://docs.cilium.io/en/stable";
const CALICO = "https://docs.tigera.io/calico/latest";
const MULTUS = "https://github.com/k8snetworkplumbingwg/multus-cni/blob/master/docs";
const GATEWAY = "https://gateway-api.sigs.k8s.io/guides";
const ISTIO = "https://istio.io/latest/docs/reference/config/security";

export const NAMESPACES_URL = `${K8S}/concepts/overview/working-with-objects/namespaces/`;

const IPPOOL: DocLink = { name: "ippool", url: `${CALICO}/reference/resources/ippool` };
const SERVICES: DocLink = { name: "services", url: `${K8S}/concepts/services-networking/service/` };
const PROBES: DocLink = {
  name: "probes",
  url: `${K8S}/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/`,
};
const HTTP_ROUTING: DocLink = { name: "http-routing", url: `${GATEWAY}/user-guides/http-routing/` };

function obj(shell: Shell, ctx: string, kind: string, ns: string | undefined, name: string) {
  return findObject(shell.world, ctx, kind, ns, name);
}

function spec(o: KubeObject | undefined): Record<string, unknown> {
  return asRecord(o?.spec);
}

function dataOf(o: KubeObject | undefined): Record<string, string> {
  return (o?.data ?? {}) as Record<string, string>;
}

/** Pasting a PEM into a manifest can change its line endings or trailing newline. */
function samePem(a: string, b: string): boolean {
  return a.replace(/\s+/g, "") === b.replace(/\s+/g, "");
}

function allOf(shell: Shell, ctx: string, kind: string, ns?: string): KubeObject[] {
  return shell.world.clusters[ctx].objects.filter(
    (o) => o.kind === kind && (ns === undefined || o.metadata.namespace === ns),
  );
}

function byAlias(shell: Shell, ctx: string, kind: string, logical: string): KubeObject | undefined {
  return allOf(shell, ctx, kind).find(
    (item) => item.metadata.name === logical || item.metadata.labels?.[NODE_ALIAS_LABEL] === logical,
  );
}

function podCIDRs(node: KubeObject | undefined): string[] {
  return asArray(asRecord(spec(node).ipam).podCIDRs).map(String);
}

function includesPort(ports: unknown, expected: number): boolean {
  return asArray(ports).some((p) => portEqual(asRecord(p).port, expected));
}

function walk(value: unknown, visit: (node: Record<string, unknown>) => void) {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    value.forEach((item) => walk(item, visit));
    return;
  }
  const rec = value as Record<string, unknown>;
  visit(rec);
  Object.values(rec).forEach((child) => walk(child, visit));
}

function httpRules(policy: KubeObject): { method: string; path: string }[] {
  const found: { method: string; path: string }[] = [];
  walk(policy.spec, (node) => {
    const http = node.http;
    if (!Array.isArray(http)) return;
    for (const rule of http) {
      const rec = asRecord(rule);
      if (typeof rec.method === "string" && typeof rec.path === "string") {
        found.push({ method: rec.method.toUpperCase(), path: rec.path });
      }
    }
  });
  return found;
}

export const questions: Question[] = [
  {
    id: "ippool",
    n: 1,
    title: "Correct the cluster IPPool",
    domain: "cni",
    weight: 5,
    context: "cluster1",
    namespaces: [],
    concepts: [
      IPPOOL,
      { name: "overlay-networking", url: `${CALICO}/networking/configuring/vxlan-ipip` },
    ],
    prompt: `Set the configuration context:

kubectl config use-context cluster1

The Calico IPPool default-ipv4-ippool was cloned from a lab and does not match this cluster.

Update it in place (do not rename it):
- cidr is 10.244.0.0/16
- encapsulation is VXLAN only: vxlanMode Always, ipipMode Never
- natOutgoing is true`,
    solution: `kubectl config use-context cluster1
kubectl apply -f - <<'EOF'
apiVersion: crd.projectcalico.org/v1
kind: IPPool
metadata:
  name: default-ipv4-ippool
spec:
  cidr: 10.244.0.0/16
  natOutgoing: true
  ipipMode: Never
  vxlanMode: Always
EOF`,
    grade: (shell) => {
      const pool = obj(shell, "cluster1", "IPPool", undefined, "default-ipv4-ippool");
      const s = spec(pool);
      return [
        { label: "cidr is 10.244.0.0/16", ok: s.cidr === "10.244.0.0/16" },
        { label: "VXLAN on, IPIP off", ok: s.vxlanMode === "Always" && s.ipipMode === "Never" },
        { label: "natOutgoing is true", ok: s.natOutgoing === true },
      ];
    },
  },
  {
    id: "multus",
    n: 2,
    title: "Attach a second interface",
    domain: "cni",
    weight: 5,
    context: "cluster1",
    namespaces: ["telco"],
    concepts: [
      { name: "multus", url: `${MULTUS}/quickstart.md` },
      { name: "network-attachments", url: `${MULTUS}/how-to-use.md` },
    ],
    prompt: `Context: cluster1

Pod telco/upf must be multi-homed. Create a NetworkAttachmentDefinition named lowlat in namespace telco:
- CNI type macvlan
- master eth1
- bridge mode
- an ipam block of your choice on 192.168.200.0/24

Then set the pod annotation:
k8s.v1.cni.cncf.io/networks=lowlat

Do not recreate the pod with a new name.`,
    solution: `kubectl config use-context cluster1
kubectl apply -f - <<'EOF'
apiVersion: k8s.cni.cncf.io/v1
kind: NetworkAttachmentDefinition
metadata:
  name: lowlat
  namespace: telco
spec:
  config: |
    {
      "cniVersion": "0.3.1",
      "type": "macvlan",
      "master": "eth1",
      "mode": "bridge",
      "ipam": { "type": "host-local", "subnet": "192.168.200.0/24", "rangeStart": "192.168.200.20", "rangeEnd": "192.168.200.50" }
    }
EOF
kubectl -n telco annotate pod upf k8s.v1.cni.cncf.io/networks=lowlat --overwrite`,
    grade: (shell) => {
      const nad = obj(shell, "cluster1", "NetworkAttachmentDefinition", "telco", "lowlat");
      const config = String(asRecord(nad?.spec).config ?? "");
      const pod = obj(shell, "cluster1", "Pod", "telco", "upf");
      const ann = pod?.metadata.annotations?.["k8s.v1.cni.cncf.io/networks"] ?? "";
      return [
        { label: "NetworkAttachmentDefinition telco/lowlat exists", ok: Boolean(nad) },
        { label: "macvlan master is eth1", ok: config.includes("macvlan") && config.includes("eth1") },
        { label: "pod upf annotated with lowlat", ok: ann.includes("lowlat") },
      ];
    },
  },
  {
    id: "podcidr",
    n: 3,
    title: "Repair a blackholed pod CIDR",
    domain: "cni",
    weight: 5,
    context: "cluster1",
    namespaces: [],
    concepts: [
      { name: "cluster-pool-ipam", url: `${CILIUM}/network/concepts/ipam/cluster-pool/` },
      { name: "ciliumnode", url: `${CILIUM}/network/kubernetes/ipam-cluster-pool/` },
    ],
    prompt: `Context: cluster1

frontend in shop cannot reach api at 10.244.2.15. Evidence is on the workstation:

cat /opt/course/3/ip-route.txt
cat /opt/course/3/tcpdump.txt

node1 owns 10.244.1.0/24 and node3 owns 10.244.3.0/24. The node labeled ${NODE_ALIAS_LABEL}=node2 was programmed with the wrong Cilium pod CIDR, so the route to 10.244.2.0/24 is missing and ICMP comes back unreachable.

CiliumNode is the mutable IPAM record. Node.spec.podCIDR is immutable once the kubelet registers the node, on kind and minikube as well as a real cluster. The CiliumNode for this node is named node2 and labeled ${NODE_ALIAS_LABEL}=node2.

Set spec.ipam.podCIDRs to a single entry, 10.244.2.0/24. Do not change the CiliumNode for node1 or node3.

${LOCAL_FILES}`,
    solution: `kubectl config use-context cluster1
kubectl patch ciliumnode node2 --type=merge -p '{"spec":{"ipam":{"podCIDRs":["10.244.2.0/24"]}}}'`,
    grade: (shell) => {
      const node = byAlias(shell, "cluster1", "CiliumNode", "node2");
      const node1 = byAlias(shell, "cluster1", "CiliumNode", "node1");
      const cidrs = podCIDRs(node);
      const cidrs1 = podCIDRs(node1);
      return [
        { label: "node2 Cilium pod CIDR is 10.244.2.0/24", ok: cidrs.length === 1 && cidrs[0] === "10.244.2.0/24" },
        {
          label: "node1 Cilium pod CIDR unchanged",
          ok: cidrs1.includes("10.244.1.0/24") && !cidrs1.includes("10.244.2.0/24"),
        },
      ];
    },
  },
  {
    id: "catalog-svc",
    n: 4,
    title: "Publish catalog as ClusterIP",
    domain: "svc",
    weight: 4,
    context: "cluster1",
    namespaces: ["shop"],
    concepts: [SERVICES],
    prompt: `Context: cluster1

Deployment shop/catalog is ready. Pods are labeled app=catalog and listen on 8080. There is no Service.

Create Service shop/catalog:
- type ClusterIP
- selector app=catalog
- service port 80
- targetPort 8080
- protocol TCP`,
    solution: `kubectl config use-context cluster1
kubectl apply -f - <<'EOF'
apiVersion: v1
kind: Service
metadata:
  name: catalog
  namespace: shop
spec:
  type: ClusterIP
  selector:
    app: catalog
  ports:
  - name: http
    port: 80
    targetPort: 8080
    protocol: TCP
EOF`,
    grade: (shell) => {
      const svc = obj(shell, "cluster1", "Service", "shop", "catalog");
      const s = spec(svc);
      const ports = asArray(s.ports);
      const port = asRecord(ports[0]);
      const selector = asRecord(s.selector);
      return [
        { label: "Service shop/catalog exists", ok: Boolean(svc) },
        { label: "selector app=catalog", ok: selector.app === "catalog" },
        { label: "port 80 targets 8080", ok: portEqual(port.port, 80) && portEqual(port.targetPort, 8080) },
      ];
    },
  },
  {
    id: "endpointslice",
    n: 5,
    title: "Headless Service and EndpointSlice",
    domain: "svc",
    weight: 4,
    context: "cluster1",
    namespaces: ["legacy"],
    concepts: [
      SERVICES,
      { name: "endpoint-slices", url: `${K8S}/concepts/services-networking/endpoint-slices/` },
    ],
    prompt: `Context: cluster1

A database lives outside the cluster at 192.0.2.40:5432. Publish it inside namespace legacy without selectors.

Create Service legacy/billing-db:
- clusterIP None (headless)
- port 5432, protocol TCP
- no selector

Create EndpointSlice legacy/billing-db:
- label kubernetes.io/service-name=billing-db
- addressType IPv4
- address 192.0.2.40
- port 5432 TCP`,
    solution: `kubectl config use-context cluster1
kubectl apply -f - <<'EOF'
apiVersion: v1
kind: Service
metadata:
  name: billing-db
  namespace: legacy
spec:
  clusterIP: None
  ports:
  - name: postgres
    port: 5432
    protocol: TCP
---
apiVersion: discovery.k8s.io/v1
kind: EndpointSlice
metadata:
  name: billing-db
  namespace: legacy
  labels:
    kubernetes.io/service-name: billing-db
addressType: IPv4
ports:
- name: postgres
  port: 5432
  protocol: TCP
endpoints:
- addresses:
  - 192.0.2.40
EOF`,
    grade: (shell) => {
      const svc = obj(shell, "cluster1", "Service", "legacy", "billing-db");
      const slice = obj(shell, "cluster1", "EndpointSlice", "legacy", "billing-db");
      const s = spec(svc);
      const addresses = new Set<string>();
      walk(slice, (node) => {
        const list = node.addresses;
        if (Array.isArray(list)) list.forEach((a) => typeof a === "string" && addresses.add(a));
      });
      return [
        { label: "headless Service billing-db", ok: s.clusterIP === "None" && !s.selector },
        { label: "service port 5432", ok: includesPort(s.ports, 5432) },
        {
          label: "EndpointSlice labeled for the Service",
          ok: slice?.metadata.labels?.["kubernetes.io/service-name"] === "billing-db",
        },
        { label: "slice address 192.0.2.40 port 5432", ok: addresses.has("192.0.2.40") && includesPort(slice?.ports ?? spec(slice).ports, 5432) },
      ];
    },
  },
  {
    id: "endpoints",
    n: 6,
    title: "Make payments and checkout ready",
    domain: "svc",
    weight: 5,
    context: "cluster1",
    namespaces: ["pay"],
    concepts: [
      { name: "debug-services", url: `${K8S}/tasks/debug/debug-application/debug-service/` },
      PROBES,
    ],
    prompt: `Context: cluster1

Two pay workloads are dark. Describe them before editing.

1. Service pay/payments selects app=payments and targets port 80. The Deployment is payment-api, labeled app=payment-api, listening on 8443. Fix the Service selector and targetPort. Keep the Service port at 8443.

2. Deployment pay/checkout listens on 8080, but its readiness probe hits port 9090, so it never becomes Ready. Point the probe at port 8080. Leave the path /healthz.

dig payments.pay.svc.cluster.local should already resolve; the bug is not DNS.`,
    solution: `kubectl config use-context cluster1
kubectl -n pay patch svc payments --type=merge -p '{"spec":{"selector":{"app":"payment-api"},"ports":[{"name":"https","port":8443,"targetPort":8443,"protocol":"TCP"}]}}'
kubectl -n pay patch deploy checkout --type=strategic -p '{"spec":{"template":{"spec":{"containers":[{"name":"app","readinessProbe":{"httpGet":{"path":"/healthz","port":8080}}}]}}}}'`,
    grade: (shell) => {
      const svc = obj(shell, "cluster1", "Service", "pay", "payments");
      const s = spec(svc);
      const port = asRecord(asArray(s.ports)[0]);
      const deploy = obj(shell, "cluster1", "Deployment", "pay", "checkout");
      let probePort: unknown;
      let probePath: unknown;
      walk(deploy?.spec, (node) => {
        const http = asRecord(node.httpGet);
        if ("port" in http) {
          probePort = http.port;
          probePath = http.path;
        }
      });
      return [
        { label: "payments selector is app=payment-api", ok: asRecord(s.selector).app === "payment-api" },
        { label: "payments targetPort is 8443", ok: portEqual(port.targetPort, 8443) && portEqual(port.port, 8443) },
        { label: "checkout readiness probe port is 8080", ok: portEqual(probePort, 8080) && probePath === "/healthz" },
      ];
    },
  },
  {
    id: "coredns",
    n: 7,
    title: "Stub domain in CoreDNS",
    domain: "svc",
    weight: 5,
    context: "cluster1",
    namespaces: ["kube-system"],
    concepts: [
      { name: "coredns", url: `${K8S}/tasks/administer-cluster/dns-custom-nameservers/` },
    ],
    prompt: `Context: cluster1

Pods must resolve example.internal via the corporate DNS at 10.0.0.53. Cluster names must keep using CoreDNS, and everything else must still forward to 1.1.1.1.

Edit ConfigMap kube-system/coredns key Corefile. Add a server block for example.internal that forwards to 10.0.0.53. Keep the existing .:53 block, including forward . 1.1.1.1.`,
    solution: `kubectl config use-context cluster1
kubectl apply -f - <<'EOF'
apiVersion: v1
kind: ConfigMap
metadata:
  name: coredns
  namespace: kube-system
data:
  Corefile: |
    .:53 {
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
    example.internal:53 {
        errors
        cache 30
        forward . 10.0.0.53
    }
EOF`,
    grade: (shell) => {
      const file = dataOf(obj(shell, "cluster1", "ConfigMap", "kube-system", "coredns")).Corefile ?? "";
      return [
        { label: "stub zone example.internal", ok: file.includes("example.internal") },
        { label: "stub forwards to 10.0.0.53", ok: file.includes("10.0.0.53") },
        { label: "default forward 1.1.1.1 kept", ok: file.includes("1.1.1.1") },
      ];
    },
  },
  {
    id: "kubeproxy",
    n: 8,
    title: "Turn on kube-proxy replacement",
    domain: "svc",
    weight: 3,
    context: "cluster1",
    namespaces: ["kube-system"],
    concepts: [
      { name: "kube-proxy-replacement", url: `${CILIUM}/network/kubernetes/kubeproxy-free/` },
      { name: "masquerading", url: `${CILIUM}/network/concepts/masquerading/` },
    ],
    prompt: `Context: cluster1

Cilium is installed but still expecting kube-proxy. In ConfigMap kube-system/cilium-config set:
- kube-proxy-replacement to true
- enable-bpf-masquerade to true

Leave the other keys alone. A merge patch is the safe edit.`,
    solution: `kubectl config use-context cluster1
kubectl -n kube-system patch cm cilium-config --type=merge -p '{"data":{"kube-proxy-replacement":"true","enable-bpf-masquerade":"true"}}'`,
    grade: (shell) => {
      const data = dataOf(obj(shell, "cluster1", "ConfigMap", "kube-system", "cilium-config"));
      const kpr = (data["kube-proxy-replacement"] ?? "").trim();
      return [
        { label: "kube-proxy-replacement is true or strict", ok: kpr === "true" || kpr === "strict" },
        { label: "BPF masquerade enabled", ok: (data["enable-bpf-masquerade"] ?? "").trim() === "true" },
      ];
    },
  },
  {
    id: "gateway",
    n: 9,
    title: "Route /api through a Gateway",
    domain: "svc",
    weight: 4,
    context: "cluster1",
    namespaces: ["edge"],
    concepts: [
      { name: "gateways", url: `${GATEWAY}/getting-started/simple-gateway/` },
      HTTP_ROUTING,
    ],
    prompt: `Context: cluster1

GatewayClass cilium already exists. Service edge/storefront listens on 8080.

Create Gateway edge/public:
- gatewayClassName cilium
- one HTTP listener named http, port 80, hostname shop.example.com

Create HTTPRoute edge/shop:
- parentRefs name public
- hostname shop.example.com
- path prefix /api
- backendRef storefront port 8080

A later task adds TLS to this same Gateway — keep the HTTP listener when you do.`,
    solution: `kubectl config use-context cluster1
kubectl apply -f - <<'EOF'
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: public
  namespace: edge
spec:
  gatewayClassName: cilium
  listeners:
  - name: http
    protocol: HTTP
    port: 80
    hostname: shop.example.com
    allowedRoutes:
      namespaces:
        from: Same
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: shop
  namespace: edge
spec:
  parentRefs:
  - name: public
    namespace: edge
  hostnames:
  - shop.example.com
  rules:
  - matches:
    - path:
        type: PathPrefix
        value: /api
    backendRefs:
    - name: storefront
      port: 8080
EOF`,
    grade: (shell) => {
      const gw = obj(shell, "cluster1", "Gateway", "edge", "public");
      const listeners = asArray(spec(gw).listeners).map(asRecord);
      const http = listeners.find((l) => l.protocol === "HTTP" && portEqual(l.port, 80));
      const route = obj(shell, "cluster1", "HTTPRoute", "edge", "shop");
      const rs = spec(route);
      let pathOk = false;
      let backendOk = false;
      let parentOk = false;
      walk(rs, (node) => {
        if (node.value === "/api") pathOk = true;
        if (node.name === "storefront" && portEqual(node.port, 8080)) backendOk = true;
        if (node.name === "public") parentOk = true;
      });
      const hosts = asArray(rs.hostnames).map(String);
      return [
        { label: "Gateway class cilium", ok: spec(gw).gatewayClassName === "cilium" },
        { label: "HTTP :80 hostname shop.example.com", ok: Boolean(http) && http?.hostname === "shop.example.com" },
        {
          label: "HTTPRoute /api -> storefront:8080",
          ok: Boolean(route) && pathOk && backendOk && parentOk && hosts.includes("shop.example.com"),
        },
      ];
    },
  },
  {
    id: "llm",
    n: 10,
    title: "Inference pool for LLM traffic",
    domain: "adv",
    weight: 5,
    context: "cluster1",
    namespaces: ["ai"],
    concepts: [
      { name: "inference-pools", url: "https://gateway-api-inference-extension.sigs.k8s.io/api-types/inferencepool/" },
      HTTP_ROUTING,
    ],
    prompt: `Context: cluster1

Namespace ai serves a model. Pods are labeled app=vllm and listen on 8000. Gateway ai/inference-gw is already accepting HTTP for llm.example.com.

Create InferencePool ai/vllm-llama:
- selector app=vllm
- targetPorts: one port, number 8000

Use inference.networking.k8s.io/v1. The lab runs no endpoint picker, so endpointPickerRef is not needed.

Create HTTPRoute ai/llm attached to Gateway inference-gw:
- path prefix /v1
- backendRef kind InferencePool, group inference.networking.k8s.io, name vllm-llama

Do not send /v1 at the vllm Service directly — the pool is the backend.`,
    solution: `kubectl config use-context cluster1
kubectl apply -f - <<'EOF'
apiVersion: inference.networking.k8s.io/v1
kind: InferencePool
metadata:
  name: vllm-llama
  namespace: ai
spec:
  targetPorts:
  - number: 8000
  selector:
    matchLabels:
      app: vllm
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: llm
  namespace: ai
spec:
  parentRefs:
  - name: inference-gw
    namespace: ai
  rules:
  - matches:
    - path:
        type: PathPrefix
        value: /v1
    backendRefs:
    - group: inference.networking.k8s.io
      kind: InferencePool
      name: vllm-llama
      port: 8000
EOF`,
    grade: (shell) => {
      const pool = obj(shell, "cluster1", "InferencePool", "ai", "vllm-llama");
      const sel = asRecord(asRecord(spec(pool).selector).matchLabels);
      const ports = asArray(spec(pool).targetPorts);
      const route = obj(shell, "cluster1", "HTTPRoute", "ai", "llm");
      let path = false;
      let backend = false;
      let parent = false;
      walk(spec(route), (node) => {
        if (node.value === "/v1") path = true;
        if (node.kind === "InferencePool" && node.name === "vllm-llama") backend = true;
        if (node.name === "inference-gw") parent = true;
      });
      return [
        {
          label: "v1 pool selects app=vllm on port 8000",
          // The simulator stores any apiVersion; a real cluster only serves v1.
          ok:
            pool?.apiVersion === "inference.networking.k8s.io/v1" &&
            sel.app === "vllm" &&
            ports.length === 1 &&
            portEqual(asRecord(ports[0]).number, 8000),
        },
        { label: "route /v1 parents inference-gw", ok: Boolean(route) && path && parent },
        { label: "backend is InferencePool vllm-llama", ok: backend },
      ];
    },
  },
  {
    id: "bgp",
    n: 11,
    title: "Advertise a LoadBalancer pool",
    domain: "adv",
    weight: 5,
    context: "cluster1",
    namespaces: ["expose"],
    concepts: [
      { name: "bgp", url: `${CILIUM}/network/bgp-control-plane/bgp-control-plane-configuration/` },
      { name: "lb-ipam", url: `${CILIUM}/network/lb-ipam/` },
    ],
    prompt: `Context: cluster1

The TOR should learn this cluster's service IPs.

Create CiliumBGPClusterConfig dc1:
- local ASN 65001
- one peer named isp, peer ASN 65002, peer address 198.51.100.1

Create CiliumLoadBalancerIPPool public with block cidr 198.51.100.0/24.

Service expose/web is ClusterIP. Change its type to LoadBalancer so the pool can allocate an address. Leave the selector and port 80 in place.`,
    solution: `kubectl config use-context cluster1
kubectl apply -f - <<'EOF'
apiVersion: cilium.io/v2
kind: CiliumBGPClusterConfig
metadata:
  name: dc1
spec:
  bgpInstances:
  - name: default
    localASN: 65001
    peers:
    - name: isp
      peerASN: 65002
      peerAddress: 198.51.100.1
      peerConfigRef:
        name: isp-peer
---
apiVersion: cilium.io/v2
kind: CiliumLoadBalancerIPPool
metadata:
  name: public
spec:
  blocks:
  - cidr: 198.51.100.0/24
EOF
kubectl -n expose patch svc web --type=merge -p '{"spec":{"type":"LoadBalancer"}}'`,
    grade: (shell) => {
      const bgp = obj(shell, "cluster1", "CiliumBGPClusterConfig", undefined, "dc1");
      let asn = false;
      let peer = false;
      walk(bgp?.spec, (node) => {
        if (portEqual(node.localASN, 65001)) asn = true;
        if (portEqual(node.peerASN, 65002) && node.peerAddress === "198.51.100.1") peer = true;
      });
      const pool = obj(shell, "cluster1", "CiliumLoadBalancerIPPool", undefined, "public");
      let cidr = false;
      walk(pool, (node) => {
        if (node.cidr === "198.51.100.0/24") cidr = true;
      });
      const web = obj(shell, "cluster1", "Service", "expose", "web");
      return [
        { label: "BGP local ASN 65001", ok: Boolean(bgp) && asn },
        { label: "peer 198.51.100.1 ASN 65002", ok: peer },
        { label: "pool 198.51.100.0/24 and Service type LoadBalancer", ok: cidr && spec(web).type === "LoadBalancer" },
      ];
    },
  },
  {
    id: "egress",
    n: 12,
    title: "Pin payments egress",
    domain: "adv",
    weight: 5,
    context: "cluster1",
    namespaces: ["payments"],
    concepts: [
      { name: "egress-gateway", url: `${CILIUM}/network/egress-gateway/egress-gateway/` },
    ],
    prompt: `Context: cluster1

Pods labeled app=payments in namespace payments must leave the cluster through the node labeled ckne.lab/node=node2. That node is already labeled role=egress. Its egress IP is 198.51.100.50. On kind or minikube the Node object is not named node2; select it by the label.

Create a cluster-scoped CiliumEgressGatewayPolicy named payments-out:
- select those pods (namespace payments, label app=payments)
- destinationCIDRs 0.0.0.0/0
- excludedCIDRs 10.0.0.0/8 so pod and service traffic stays in-cluster
- egressGateway nodeSelector role=egress and egressIP 198.51.100.50`,
    solution: `kubectl config use-context cluster1
kubectl apply -f - <<'EOF'
apiVersion: cilium.io/v2
kind: CiliumEgressGatewayPolicy
metadata:
  name: payments-out
spec:
  selectors:
  - podSelector:
      matchLabels:
        app: payments
    namespaceSelector:
      matchLabels:
        kubernetes.io/metadata.name: payments
  destinationCIDRs:
  - 0.0.0.0/0
  excludedCIDRs:
  - 10.0.0.0/8
  egressGateway:
    nodeSelector:
      matchLabels:
        role: egress
    egressIP: 198.51.100.50
EOF`,
    grade: (shell) => {
      const pol = obj(shell, "cluster1", "CiliumEgressGatewayPolicy", undefined, "payments-out");
      const text = JSON.stringify(pol?.spec ?? {});
      const node = byAlias(shell, "cluster1", "Node", "node2");
      return [
        { label: "policy payments-out exists", ok: Boolean(pol) },
        { label: "selects payments pods, excludes 10.0.0.0/8", ok: text.includes("payments") && text.includes("0.0.0.0/0") && text.includes("10.0.0.0/8") },
        { label: "egress IP 198.51.100.50 via role=egress", ok: text.includes("198.51.100.50") && text.includes("egress") },
        { label: "node2 still labeled role=egress", ok: node?.metadata.labels?.role === "egress" },
      ];
    },
  },
  {
    id: "mesh",
    n: 13,
    title: "Prepare cluster mesh",
    domain: "adv",
    weight: 5,
    context: "cluster1, cluster2",
    namespaces: ["kube-system", "shop"],
    concepts: [
      { name: "cluster-mesh", url: `${CILIUM}/network/clustermesh/setup/` },
      { name: "service-export", url: `${CILIUM}/network/clustermesh/mcsapi/` },
      IPPOOL,
    ],
    prompt: `You have two clusters. Identities and pod CIDRs collide, and shop/inventory is not exported.

On cluster1 ConfigMap kube-system/cilium-config set cluster-name=cluster1 and cluster-id=1.
On cluster2 set cluster-name=cluster2 and cluster-id=2.

cluster2 IPPool default-ipv4-ippool overlaps cluster1 (10.244.0.0/16). Change only cluster2's pool cidr to 10.245.0.0/16.

Export Service shop/inventory from cluster1 with a ServiceExport of the same name and namespace. The Service already exists.

Use --context or use-context so you edit the cluster you think you are editing.`,
    solution: `kubectl --context cluster1 -n kube-system patch cm cilium-config --type=merge -p '{"data":{"cluster-name":"cluster1","cluster-id":"1"}}'
kubectl --context cluster2 -n kube-system patch cm cilium-config --type=merge -p '{"data":{"cluster-name":"cluster2","cluster-id":"2"}}'
kubectl --context cluster2 apply -f - <<'EOF'
apiVersion: crd.projectcalico.org/v1
kind: IPPool
metadata:
  name: default-ipv4-ippool
spec:
  cidr: 10.245.0.0/16
  natOutgoing: true
  ipipMode: Never
  vxlanMode: Always
EOF
kubectl --context cluster1 apply -f - <<'EOF'
apiVersion: multicluster.x-k8s.io/v1alpha1
kind: ServiceExport
metadata:
  name: inventory
  namespace: shop
EOF`,
    grade: (shell) => {
      const a = dataOf(obj(shell, "cluster1", "ConfigMap", "kube-system", "cilium-config"));
      const b = dataOf(obj(shell, "cluster2", "ConfigMap", "kube-system", "cilium-config"));
      const pool = obj(shell, "cluster2", "IPPool", undefined, "default-ipv4-ippool");
      const exp = obj(shell, "cluster1", "ServiceExport", "shop", "inventory");
      const pool1 = obj(shell, "cluster1", "IPPool", undefined, "default-ipv4-ippool");
      return [
        { label: "cluster1 name and id", ok: a["cluster-name"]?.trim() === "cluster1" && a["cluster-id"]?.trim() === "1" },
        { label: "cluster2 name and id", ok: b["cluster-name"]?.trim() === "cluster2" && b["cluster-id"]?.trim() === "2" },
        { label: "cluster2 pod CIDR 10.245.0.0/16", ok: spec(pool).cidr === "10.245.0.0/16" },
        { label: "cluster1 pool not overwritten by cluster2", ok: spec(pool1).cidr !== "10.245.0.0/16" },
        { label: "ServiceExport shop/inventory", ok: Boolean(exp) },
      ];
    },
  },
  {
    id: "netpol",
    n: 14,
    title: "Default deny, DNS, and the api path",
    domain: "sec",
    weight: 7,
    context: "cluster1",
    namespaces: ["shop"],
    concepts: [
      { name: "network-policies", url: `${K8S}/concepts/services-networking/network-policies/` },
    ],
    prompt: `Context: cluster1. Namespace shop.

Build three NetworkPolicies (names are yours):

1. Default deny ingress and egress for every pod in shop. Empty podSelector, both policy types, no allow rules.

2. Allow egress DNS from shop pods to kube-system pods labeled k8s-app=kube-dns, UDP and TCP 53. Select the namespace with kubernetes.io/metadata.name=kube-system.

3. Allow ingress to pods app=api only from pods app=frontend, TCP 8080.

Without the DNS policy, the default deny is a trap.`,
    solution: `kubectl config use-context cluster1
kubectl apply -f - <<'EOF'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny
  namespace: shop
spec:
  podSelector: {}
  policyTypes:
  - Ingress
  - Egress
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: allow-dns
  namespace: shop
spec:
  podSelector: {}
  policyTypes:
  - Egress
  egress:
  - to:
    - namespaceSelector:
        matchLabels:
          kubernetes.io/metadata.name: kube-system
      podSelector:
        matchLabels:
          k8s-app: kube-dns
    ports:
    - protocol: UDP
      port: 53
    - protocol: TCP
      port: 53
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: frontend-to-api
  namespace: shop
spec:
  podSelector:
    matchLabels:
      app: api
  policyTypes:
  - Ingress
  ingress:
  - from:
    - podSelector:
        matchLabels:
          app: frontend
    ports:
    - protocol: TCP
      port: 8080
EOF`,
    grade: (shell) => {
      const pols = allOf(shell, "cluster1", "NetworkPolicy", "shop");
      const deniesIn = pols.some((p) => {
        const s = spec(p);
        const types = asArray(s.policyTypes).map(String);
        const sel = asRecord(s.podSelector);
        const empty = Object.keys(sel).length === 0;
        return empty && types.includes("Ingress") && asArray(s.ingress).length === 0;
      });
      const deniesEg = pols.some((p) => {
        const s = spec(p);
        const types = asArray(s.policyTypes).map(String);
        const sel = asRecord(s.podSelector);
        return Object.keys(sel).length === 0 && types.includes("Egress") && asArray(s.egress).length === 0;
      });
      const dns = pols.some((p) => {
        const text = JSON.stringify(p.spec ?? {});
        return text.includes("53") && (text.includes("kube-dns") || text.includes("kube-system"));
      });
      const allow = pols.some((p) => {
        const s = spec(p);
        if (asRecord(asRecord(s.podSelector).matchLabels).app !== "api") return false;
        const text = JSON.stringify(s.ingress ?? {});
        return text.includes("frontend") && text.includes("8080");
      });
      return [
        { label: "default deny ingress and egress", ok: deniesIn && deniesEg },
        { label: "DNS egress to kube-dns:53", ok: dns },
        { label: "frontend may call api:8080", ok: allow },
      ];
    },
  },
  {
    id: "l7",
    n: 15,
    title: "L7 policy on the api",
    domain: "sec",
    weight: 6,
    context: "cluster1",
    namespaces: ["shop"],
    concepts: [
      { name: "layer-7-policies", url: `${CILIUM}/security/policy/layer7/` },
      { name: "http-policies", url: `${CILIUM}/security/http/` },
    ],
    prompt: `Context: cluster1

The L4 policy is not enough for shop/api. Add a CiliumNetworkPolicy in namespace shop (any name) that selects endpoints app=api and allows ingress only from endpoints app=frontend to TCP 8080, and only these HTTP calls:
- GET /healthz
- POST /v1/orders

Other methods and paths must not be listed.`,
    solution: `kubectl config use-context cluster1
kubectl apply -f - <<'EOF'
apiVersion: cilium.io/v2
kind: CiliumNetworkPolicy
metadata:
  name: api-l7
  namespace: shop
spec:
  endpointSelector:
    matchLabels:
      app: api
  ingress:
  - fromEndpoints:
    - matchLabels:
        app: frontend
    toPorts:
    - ports:
      - port: "8080"
        protocol: TCP
      rules:
        http:
        - method: GET
          path: /healthz
        - method: POST
          path: /v1/orders
EOF`,
    grade: (shell) => {
      const pols = allOf(shell, "cluster1", "CiliumNetworkPolicy", "shop");
      const hit = pols.find((p) => asRecord(asRecord(spec(p).endpointSelector).matchLabels).app === "api");
      const rules = hit ? httpRules(hit) : [];
      const text = JSON.stringify(hit?.spec ?? {});
      return [
        { label: "Cilium policy selects app=api", ok: Boolean(hit) },
        { label: "from frontend to port 8080", ok: text.includes("frontend") && text.includes("8080") },
        {
          label: "GET /healthz and POST /v1/orders",
          ok: rules.some((r) => r.method === "GET" && r.path === "/healthz") && rules.some((r) => r.method === "POST" && r.path === "/v1/orders"),
        },
      ];
    },
  },
  {
    id: "wireguard",
    n: 16,
    title: "Encrypt node traffic",
    domain: "sec",
    weight: 4,
    context: "cluster1",
    namespaces: ["kube-system"],
    concepts: [
      { name: "wireguard", url: `${CILIUM}/security/network/encryption-wireguard/` },
    ],
    prompt: `Context: cluster1

Enable WireGuard encryption for Cilium on cluster1 only. In ConfigMap kube-system/cilium-config set enable-wireguard to the string true.

Do not flip the key on cluster2. Do not remove kube-proxy-replacement if you already set it.`,
    solution: `kubectl config use-context cluster1
kubectl -n kube-system patch cm cilium-config --type=merge -p '{"data":{"enable-wireguard":"true"}}'`,
    grade: (shell) => {
      const a = dataOf(obj(shell, "cluster1", "ConfigMap", "kube-system", "cilium-config"));
      const b = dataOf(obj(shell, "cluster2", "ConfigMap", "kube-system", "cilium-config"));
      return [
        { label: "cluster1 enable-wireguard true", ok: (a["enable-wireguard"] ?? "").trim() === "true" },
        { label: "cluster2 encryption left off", ok: (b["enable-wireguard"] ?? "false").trim() !== "true" },
      ];
    },
  },
  {
    id: "tls",
    n: 17,
    title: "Terminate TLS on the Gateway",
    domain: "sec",
    weight: 4,
    context: "cluster1",
    namespaces: ["edge"],
    concepts: [
      { name: "gateway-tls", url: `${GATEWAY}/user-guides/tls/` },
      { name: "secrets", url: `${K8S}/concepts/configuration/secret/` },
    ],
    prompt: `Context: cluster1

Certificate material is on the workstation:
/opt/course/18/tls.crt
/opt/course/18/tls.key

Create TLS Secret edge/shop-tls from those files (kubectl create secret tls).

Gateway edge/public — create it if the HTTP task is still open — needs an HTTPS listener:
- name https, protocol HTTPS, port 443
- hostname shop.example.com
- tls.mode Terminate
- certificateRefs Secret shop-tls

Keep the HTTP listener on port 80 if it is already there.

${LOCAL_FILES}`,
    solution: `kubectl config use-context cluster1
# Local cluster mode: --cert=local/workspace/opt/course/18/tls.crt --key=local/workspace/opt/course/18/tls.key
kubectl -n edge create secret tls shop-tls --cert=/opt/course/18/tls.crt --key=/opt/course/18/tls.key
kubectl apply -f - <<'EOF'
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: public
  namespace: edge
spec:
  gatewayClassName: cilium
  listeners:
  - name: http
    protocol: HTTP
    port: 80
    hostname: shop.example.com
    allowedRoutes:
      namespaces:
        from: Same
  - name: https
    protocol: HTTPS
    port: 443
    hostname: shop.example.com
    tls:
      mode: Terminate
      certificateRefs:
      - kind: Secret
        name: shop-tls
    allowedRoutes:
      namespaces:
        from: Same
EOF`,
    grade: (shell) => {
      const secret = obj(shell, "cluster1", "Secret", "edge", "shop-tls");
      const crt = secret?.stringData?.["tls.crt"] ?? "";
      const gw = obj(shell, "cluster1", "Gateway", "edge", "public");
      const listeners = asArray(spec(gw).listeners).map(asRecord);
      const https = listeners.find((l) => l.protocol === "HTTPS" || portEqual(l.port, 443));
      const refs = asArray(asRecord(https?.tls).certificateRefs).map(asRecord);
      return [
        { label: "Secret contains the issued certificate", ok: samePem(crt, LAB_TLS_CRT) },
        { label: "HTTPS listener on 443", ok: Boolean(https) && https?.hostname === "shop.example.com" && portEqual(https?.port, 443) },
        { label: "TLS terminates with shop-tls", ok: asRecord(https?.tls).mode === "Terminate" && refs.some((r) => r.name === "shop-tls") },
      ];
    },
  },
  {
    id: "authz",
    n: 18,
    title: "mTLS and a workload principal",
    domain: "sec",
    weight: 4,
    context: "cluster1",
    namespaces: ["payments"],
    concepts: [
      { name: "peer-authentication", url: `${ISTIO}/peer_authentication/` },
      { name: "authorization-policy", url: `${ISTIO}/authorization-policy/` },
    ],
    prompt: `Context: cluster1. Namespace payments.

Turn on strict mesh identity and allow exactly one caller.

Create PeerAuthentication payments/default with mtls.mode STRICT.

Create AuthorizationPolicy payments/ledger-allow:
- selector app=ledger
- action ALLOW
- from principal cluster.local/ns/checkout/sa/checkout
- to port 8443

Workload ledger already runs in this namespace.`,
    solution: `kubectl config use-context cluster1
kubectl apply -f - <<'EOF'
apiVersion: security.istio.io/v1
kind: PeerAuthentication
metadata:
  name: default
  namespace: payments
spec:
  mtls:
    mode: STRICT
---
apiVersion: security.istio.io/v1
kind: AuthorizationPolicy
metadata:
  name: ledger-allow
  namespace: payments
spec:
  selector:
    matchLabels:
      app: ledger
  action: ALLOW
  rules:
  - from:
    - source:
        principals:
        - cluster.local/ns/checkout/sa/checkout
    to:
    - operation:
        ports:
        - "8443"
EOF`,
    grade: (shell) => {
      const pa = obj(shell, "cluster1", "PeerAuthentication", "payments", "default");
      const az = obj(shell, "cluster1", "AuthorizationPolicy", "payments", "ledger-allow");
      const text = JSON.stringify(az?.spec ?? {});
      return [
        { label: "namespace mTLS is STRICT", ok: asRecord(spec(pa).mtls).mode === "STRICT" },
        { label: "policy selects app=ledger and ALLOWs", ok: asRecord(asRecord(spec(az).selector).matchLabels).app === "ledger" && spec(az).action === "ALLOW" },
        {
          label: "principal checkout SA on port 8443",
          ok: text.includes("cluster.local/ns/checkout/sa/checkout") && text.includes("8443"),
        },
      ];
    },
  },
  {
    id: "hubble",
    n: 19,
    title: "Export Hubble metrics",
    domain: "obs",
    weight: 8,
    context: "cluster1",
    namespaces: ["kube-system"],
    concepts: [
      { name: "metrics", url: `${CILIUM}/observability/metrics/` },
      { name: "hubble", url: `${CILIUM}/observability/hubble/` },
    ],
    prompt: `Context: cluster1

Read /opt/course/19/hubble.txt. Flows are visible in the CLI and invisible to Prometheus. DNS denies in shop are part of that capture — fixing them is a different task.

${LOCAL_FILES}

On cluster1 ConfigMap kube-system/cilium-config set:
- hubble-metrics-server to :9965
- hubble-metrics to a comma-separated list that includes drop, dns, and http

Also create Service kube-system/hubble-metrics:
- port 9965
- selector k8s-app=cilium
- the Cilium pods already carry that label`,
    solution: `kubectl config use-context cluster1
kubectl -n kube-system patch cm cilium-config --type=merge -p '{"data":{"hubble-metrics-server":":9965","hubble-metrics":"drop,dns,http"}}'
kubectl apply -f - <<'EOF'
apiVersion: v1
kind: Service
metadata:
  name: hubble-metrics
  namespace: kube-system
spec:
  selector:
    k8s-app: cilium
  ports:
  - name: metrics
    port: 9965
    targetPort: 9965
    protocol: TCP
EOF`,
    grade: (shell) => {
      const data = dataOf(obj(shell, "cluster1", "ConfigMap", "kube-system", "cilium-config"));
      const metrics = (data["hubble-metrics"] ?? "").split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
      const server = data["hubble-metrics-server"] ?? "";
      const svc = obj(shell, "cluster1", "Service", "kube-system", "hubble-metrics");
      const port = asRecord(asArray(spec(svc).ports)[0]);
      return [
        { label: "metrics server listens on 9965", ok: server.includes("9965") },
        { label: "metrics include drop, dns, and http", ok: ["drop", "dns", "http"].every((k) => metrics.includes(k)) },
        { label: "Service selects k8s-app=cilium on 9965", ok: asRecord(spec(svc).selector)["k8s-app"] === "cilium" && portEqual(port.port, 9965) },
      ];
    },
  },
  {
    id: "trace",
    n: 20,
    title: "Read the trace and fix the endpoint",
    domain: "obs",
    weight: 7,
    context: "cluster1",
    namespaces: ["shop"],
    concepts: [SERVICES, PROBES],
    prompt: `Context: cluster1

shop/recommendations is the slow, failing hop. Read both files before you change anything:

cat /opt/course/20/trace.txt
cat /opt/course/20/envoy.log

${LOCAL_FILES}

The trace shows two different faults. Fix both on the existing objects:

1. Service shop/recommendations sends traffic to targetPort 80. The container listens on 8080. Set targetPort to 8080. Leave the Service port at 80.

2. The Deployment readiness probe requests /health and gets 404, so endpoints flap. The process is ready at /ready on port 8080. Change the probe path to /ready and keep the probe port at 8080.`,
    solution: `kubectl config use-context cluster1
kubectl -n shop patch svc recommendations --type=merge -p '{"spec":{"ports":[{"name":"http","port":80,"targetPort":8080,"protocol":"TCP"}]}}'
kubectl -n shop patch deploy recommendations --type=strategic -p '{"spec":{"template":{"spec":{"containers":[{"name":"app","readinessProbe":{"httpGet":{"path":"/ready","port":8080}}}]}}}}'`,
    grade: (shell) => {
      const svc = obj(shell, "cluster1", "Service", "shop", "recommendations");
      const port = asRecord(asArray(spec(svc).ports)[0]);
      const deploy = obj(shell, "cluster1", "Deployment", "shop", "recommendations");
      let path: unknown;
      let probePort: unknown;
      walk(deploy?.spec, (node) => {
        const http = asRecord(node.httpGet);
        if ("path" in http) {
          path = http.path;
          probePort = http.port;
        }
      });
      return [
        { label: "Service port 80 targets 8080", ok: portEqual(port.port, 80) && portEqual(port.targetPort, 8080) },
        { label: "readiness path /ready on 8080", ok: path === "/ready" && portEqual(probePort, 8080) },
      ];
    },
  },
];

export function questionById(id: string): Question | undefined {
  return questions.find((q) => q.id === id);
}
