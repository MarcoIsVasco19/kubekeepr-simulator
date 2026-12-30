export type DocPage = { id: string; group: string; title: string; body: string };

export const docs: DocPage[] = [
  {
    id: "shell",
    group: "Workstation",
    title: "Shell, contexts, manifests",
    body: `The prompt is the candidate workstation, not a node shell. k is already aliased to kubectl.

Contexts
kubectl config get-contexts
kubectl config use-context cluster1
kubectl --context cluster2 get cm -n kube-system

Write a file, then apply it
cat > /tmp/x.yaml <<'EOF'
apiVersion: v1
kind: ConfigMap
metadata:
  name: demo
  namespace: default
data:
  key: value
EOF
kubectl apply -f /tmp/x.yaml

Or send the manifest on stdin
kubectl apply -f - <<'EOF'
...
EOF

apply merges your manifest into the live object. Fields you leave out keep their value, unless your last apply set them: then they are removed.
Built-in kinds merge containers by name and Service ports by port. Custom resources replace whole lists.

kubectl edit svc catalog -n shop opens the object. Save writes it back. If the object is invalid, nothing changes and the editor reopens with the error.

Try a change without storing it
kubectl apply -f /tmp/x.yaml --dry-run=server
--dry-run=server also validates the object. --dry-run=client does not.
kubectl create ns demo --dry-run=client -o yaml > /tmp/ns.yaml writes a manifest to start from.

kubectl patch has three types.
strategic is the default. Containers merge by name and Service ports merge by port. Built-in kinds only.
merge replaces whole lists, so a container entry must repeat its image. null deletes a key.
json runs a list of add, remove, replace, move, copy, and test operations.
Custom resources such as CiliumNode need --type=merge or --type=json.
kubectl -n shop patch deploy catalog -p '{"spec":{"replicas":2}}'
kubectl -n shop patch deploy catalog --type=json -p '[{"op":"replace","path":"/spec/replicas","value":2}]'

vi /tmp/x.yaml edits a file. Ctrl+C cancels a heredoc.
Task evidence lives under /opt/course/. help prints the short command list.

Local cluster mode uses real kubectl contexts named cluster1 and cluster2. The same evidence tree is materialized at local/workspace/opt/course/. Nodes are labeled ckne.lab/node=node1|node2|node3 because kind and minikube do not name them node1.`,
  },
  {
    id: "ippool",
    group: "CNI",
    title: "Calico IPPool",
    body: `Cluster-scoped. Encapsulation is a pair of modes, not a single field.

\`\`\`yaml
apiVersion: crd.projectcalico.org/v1
kind: IPPool
metadata:
  name: default-ipv4-ippool
spec:
  cidr: 10.244.0.0/16
  natOutgoing: true
  ipipMode: Never
  vxlanMode: Always
\`\`\`

Node pod CIDRs must fall inside the pool. Node.spec.podCIDR is immutable after the node registers. Cilium IPAM lives on CiliumNode, which is labeled ckne.lab/node so kind and minikube node names still map to node1, node2, and node3.

\`\`\`yaml
apiVersion: cilium.io/v2
kind: CiliumNode
metadata:
  name: node2
  labels:
    ckne.lab/node: node2
spec:
  ipam:
    podCIDRs:
    - 10.244.2.0/24
\`\`\`

kubectl patch ciliumnode node2 --type=merge -p '{"spec":{"ipam":{"podCIDRs":["10.244.2.0/24"]}}}'`,
  },
  {
    id: "multus",
    group: "CNI",
    title: "Multus NetworkAttachmentDefinition",
    body: `The attachment lives in the pod's namespace. spec.config is a JSON string.

\`\`\`yaml
apiVersion: k8s.cni.cncf.io/v1
kind: NetworkAttachmentDefinition
metadata:
  name: lowlat
  namespace: telco
spec:
  config: |
    {"cniVersion":"0.3.1","type":"macvlan","master":"eth1","mode":"bridge","ipam":{"type":"host-local","subnet":"192.168.200.0/24"}}
\`\`\`

Annotate the existing pod. A string or a one-item list both attach the network.
kubectl -n telco annotate pod upf k8s.v1.cni.cncf.io/networks=lowlat --overwrite`,
  },
  {
    id: "endpointslice",
    group: "Services",
    title: "Headless Service and EndpointSlice",
    body: `A Service with no selector does not create endpoints. clusterIP: None makes it headless. You publish the address yourself.

The slice must carry kubernetes.io/service-name or kube-proxy will ignore it.

\`\`\`yaml
apiVersion: v1
kind: Service
metadata:
  name: billing-db
  namespace: legacy
spec:
  clusterIP: None
  ports:
  - port: 5432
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
- port: 5432
  protocol: TCP
endpoints:
- addresses: ["192.0.2.40"]
\`\`\``,
  },
  {
    id: "coredns",
    group: "Services",
    title: "CoreDNS Corefile",
    body: `ConfigMap kube-system/coredns, key Corefile. One server block per zone. A stub zone forwards only that suffix.

\`\`\`
.:53 {
    errors
    kubernetes cluster.local in-addr.arpa ip6.arpa {
       pods insecure
       fallthrough in-addr.arpa ip6.arpa
    }
    forward . 1.1.1.1
    cache 30
}
example.internal:53 {
    errors
    cache 30
    forward . 10.0.0.53
}
\`\`\`

Keep the cluster zone. Replacing the whole Corefile with only the stub breaks in-cluster DNS.`,
  },
  {
    id: "cilium",
    group: "Cilium",
    title: "cilium-config keys",
    body: `ConfigMap kube-system/cilium-config. Values are strings. Patch data so you do not wipe unrelated keys.

kube-proxy replacement and masquerade
kube-proxy-replacement: "true"
enable-bpf-masquerade: "true"

WireGuard
enable-wireguard: "true"

Hubble metrics
hubble-metrics-server: ":9965"
hubble-metrics: "drop,dns,http"

Cluster mesh identity. IDs must be unique and pod CIDRs must not overlap.
cluster-name: "cluster1"
cluster-id: "1"

\`\`\`
kubectl -n kube-system patch cm cilium-config --type=merge -p '{"data":{"enable-wireguard":"true"}}'
\`\`\``,
  },
  {
    id: "gateway",
    group: "Gateway API",
    title: "Gateway and HTTPRoute",
    body: `GatewayClass cilium is already installed. Listeners declare protocol, port, and hostname. Routes attach with parentRefs.

\`\`\`yaml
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
  hostnames: ["shop.example.com"]
  rules:
  - matches:
    - path:
        type: PathPrefix
        value: /api
    backendRefs:
    - name: storefront
      port: 8080
\`\`\`

Applying a Gateway replaces its listener list. When you add HTTPS, include the HTTP listener in the same spec.`,
  },
  {
    id: "tls",
    group: "Gateway API",
    title: "Gateway TLS",
    body: `Create the Secret from the files you were given, then reference it. mode Terminate ends TLS at the Gateway.

kubectl -n edge create secret tls shop-tls --cert=/opt/course/18/tls.crt --key=/opt/course/18/tls.key

Local cluster mode: --cert=local/workspace/opt/course/18/tls.crt --key=local/workspace/opt/course/18/tls.key

\`\`\`yaml
- name: https
  protocol: HTTPS
  port: 443
  hostname: shop.example.com
  tls:
    mode: Terminate
    certificateRefs:
    - kind: Secret
      name: shop-tls
\`\`\``,
  },
  {
    id: "inference",
    group: "Gateway API",
    title: "InferencePool",
    body: `The Gateway API inference extension picks model endpoints. The HTTPRoute backend is the pool, not a Service.

\`\`\`yaml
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
\`\`\``,
  },
  {
    id: "bgp",
    group: "Traffic",
    title: "BGP and LoadBalancer IP pool",
    body: `Both objects are cluster-scoped. The Service still has to be type LoadBalancer or nothing is allocated.

\`\`\`yaml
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
\`\`\`

kubectl -n expose patch svc web --type=merge -p '{"spec":{"type":"LoadBalancer"}}'`,
  },
  {
    id: "egress",
    group: "Traffic",
    title: "Cilium egress gateway",
    body: `Cluster-scoped. Exclude the cluster and service CIDRs or east-west traffic is also rewritten.

\`\`\`yaml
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
\`\`\``,
  },
  {
    id: "export",
    group: "Traffic",
    title: "ServiceExport",
    body: `Multi-cluster discovery starts by exporting a Service that already exists. The export's name and namespace match the Service. It has no spec.

\`\`\`yaml
apiVersion: multicluster.x-k8s.io/v1alpha1
kind: ServiceExport
metadata:
  name: inventory
  namespace: shop
\`\`\`

Cluster mesh also requires unique cluster-name and cluster-id values, and non-overlapping pod CIDRs. Edit each cluster's own cilium-config and IPPool. --context is there so you do not have to switch back and forth.`,
  },
  {
    id: "netpol",
    group: "Policy",
    title: "NetworkPolicy",
    body: `Empty podSelector matches every pod in the namespace. policyTypes declares which directions default to deny. An empty rule list plus a policyType denies that direction.

\`\`\`yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny
  namespace: shop
spec:
  podSelector: {}
  policyTypes: ["Ingress", "Egress"]
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: allow-dns
  namespace: shop
spec:
  podSelector: {}
  policyTypes: ["Egress"]
  egress:
  - to:
    - namespaceSelector:
        matchLabels:
          kubernetes.io/metadata.name: kube-system
      podSelector:
        matchLabels:
          k8s-app: kube-dns
    ports:
    - { protocol: UDP, port: 53 }
    - { protocol: TCP, port: 53 }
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
  policyTypes: ["Ingress"]
  ingress:
  - from:
    - podSelector:
        matchLabels:
          app: frontend
    ports:
    - { protocol: TCP, port: 8080 }
\`\`\``,
  },
  {
    id: "l7",
    group: "Policy",
    title: "CiliumNetworkPolicy L7",
    body: `endpointSelector uses endpoint labels, which for these pods match the Kubernetes labels. HTTP rules sit under toPorts.

\`\`\`yaml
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
\`\`\``,
  },
  {
    id: "istio",
    group: "Policy",
    title: "PeerAuthentication and AuthorizationPolicy",
    body: `A PeerAuthentication named default with no selector sets the namespace default. STRICT rejects plaintext.

An ALLOW AuthorizationPolicy on a workload switches that workload to deny-by-default. Principals are SPIFFE-style.

\`\`\`yaml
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
        principals: ["cluster.local/ns/checkout/sa/checkout"]
    to:
    - operation:
        ports: ["8443"]
\`\`\``,
  },
];
