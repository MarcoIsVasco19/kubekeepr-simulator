export type KubeObject = {
  apiVersion: string;
  kind: string;
  metadata: {
    name: string;
    namespace?: string;
    labels?: Record<string, string>;
    annotations?: Record<string, string>;
  };
  spec?: Record<string, unknown>;
  data?: Record<string, string>;
  stringData?: Record<string, string>;
  type?: string;
  status?: Record<string, unknown>;
  [key: string]: unknown;
};

export type Cluster = {
  objects: KubeObject[];
  ipSeq: number;
};

export type World = {
  contexts: string[];
  current: string;
  clusters: Record<string, Cluster>;
  files: Record<string, string>;
  cwd: string;
};

export type Heredoc = {
  delim: string;
  lines: string[];
  argv: string[];
  redirect: { path: string; append: boolean } | null;
  stdin: boolean;
};

export type Shell = {
  world: World;
  aliases: Record<string, string>;
  heredoc: Heredoc | null;
};

export type OutLine = { stream: "out" | "err"; text: string };

export type EditRequest = {
  title: string;
  content: string;
  mode: "file" | "apply";
  path?: string;
};

export type ExecResult = {
  shell: Shell;
  lines: OutLine[];
  clear?: boolean;
  edit?: EditRequest;
};

export const NAMESPACED = new Set([
  "Pod",
  "Service",
  "Deployment",
  "ConfigMap",
  "Secret",
  "NetworkPolicy",
  "CiliumNetworkPolicy",
  "Endpoints",
  "EndpointSlice",
  "Gateway",
  "HTTPRoute",
  "NetworkAttachmentDefinition",
  "InferencePool",
  "ServiceExport",
  "ServiceImport",
  "PeerAuthentication",
  "AuthorizationPolicy",
  "DaemonSet",
  "StatefulSet",
  "ReplicaSet",
]);

const KIND_ALIAS: Record<string, string> = {
  po: "Pod",
  pod: "Pod",
  pods: "Pod",
  svc: "Service",
  service: "Service",
  services: "Service",
  deploy: "Deployment",
  deployment: "Deployment",
  deployments: "Deployment",
  cm: "ConfigMap",
  configmap: "ConfigMap",
  configmaps: "ConfigMap",
  ns: "Namespace",
  namespace: "Namespace",
  namespaces: "Namespace",
  netpol: "NetworkPolicy",
  networkpolicy: "NetworkPolicy",
  networkpolicies: "NetworkPolicy",
  cnp: "CiliumNetworkPolicy",
  ciliumnetworkpolicy: "CiliumNetworkPolicy",
  ciliumnetworkpolicies: "CiliumNetworkPolicy",
  ep: "Endpoints",
  endpoints: "Endpoints",
  endpointslice: "EndpointSlice",
  endpointslices: "EndpointSlice",
  gw: "Gateway",
  gateway: "Gateway",
  gateways: "Gateway",
  gatewayclass: "GatewayClass",
  httproute: "HTTPRoute",
  httproutes: "HTTPRoute",
  no: "Node",
  node: "Node",
  nodes: "Node",
  secret: "Secret",
  secrets: "Secret",
  ippool: "IPPool",
  ippools: "IPPool",
  netattachdef: "NetworkAttachmentDefinition",
  networkattachmentdefinition: "NetworkAttachmentDefinition",
  networkattachmentdefinitions: "NetworkAttachmentDefinition",
  ciliumegressgatewaypolicy: "CiliumEgressGatewayPolicy",
  ciliumbgpclusterconfig: "CiliumBGPClusterConfig",
  ciliumbgppeerconfig: "CiliumBGPPeerConfig",
  ciliumbgpadvertisement: "CiliumBGPAdvertisement",
  ciliumloadbalancerippool: "CiliumLoadBalancerIPPool",
  ippoolloadbalancer: "CiliumLoadBalancerIPPool",
  ciliumnode: "CiliumNode",
  ciliumnodes: "CiliumNode",
  inferencepool: "InferencePool",
  inferencepools: "InferencePool",
  serviceexport: "ServiceExport",
  serviceexports: "ServiceExport",
  serviceimport: "ServiceImport",
  peerauthentication: "PeerAuthentication",
  pa: "PeerAuthentication",
  authorizationpolicy: "AuthorizationPolicy",
  authorizationpolicies: "AuthorizationPolicy",
  ds: "DaemonSet",
  daemonset: "DaemonSet",
  sts: "StatefulSet",
  statefulset: "StatefulSet",
};

export function canonicalKind(raw: string): string {
  const head = raw.split("/")[0]?.split(".")[0] ?? raw;
  return KIND_ALIAS[head.toLowerCase()] ?? raw;
}

export function cloneShell(shell: Shell): Shell {
  return structuredClone(shell);
}

export function labelsOf(obj: KubeObject | undefined): Record<string, string> {
  return obj?.metadata.labels ?? {};
}

export function labelsMatch(
  selector: Record<string, string> | undefined,
  labels: Record<string, string> | undefined,
): boolean {
  if (!selector || Object.keys(selector).length === 0) return false;
  if (!labels) return false;
  return Object.entries(selector).every(([k, v]) => labels[k] === String(v));
}

export function clusterOf(world: World, name: string): Cluster | undefined {
  return world.clusters[name];
}

export function findObject(
  world: World,
  ctx: string,
  kind: string,
  namespace: string | undefined,
  name: string,
): KubeObject | undefined {
  const cluster = world.clusters[ctx];
  if (!cluster) return undefined;
  return cluster.objects.find(
    (o) =>
      o.kind === kind &&
      o.metadata.name === name &&
      (namespace === undefined || (o.metadata.namespace ?? "") === namespace),
  );
}

export function listObjects(
  world: World,
  ctx: string,
  kind: string,
  namespace: string | undefined,
  allNs: boolean,
): KubeObject[] {
  const cluster = world.clusters[ctx];
  if (!cluster) return [];
  return cluster.objects.filter((o) => {
    if (o.kind !== kind) return false;
    if (!NAMESPACED.has(kind) || allNs) return true;
    return (o.metadata.namespace ?? "") === (namespace ?? "default");
  });
}

export function portEqual(value: unknown, expected: number): boolean {
  return value === expected || value === String(expected);
}

export function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
