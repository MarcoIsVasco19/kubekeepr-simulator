/**
 * Fixed kubectl reads used to grade a live cluster.
 * Arguments are assembled here so the server route never interpolates a shell string.
 */

export const CLUSTER_CONTEXTS = ["cluster1", "cluster2"] as const;

export type ClusterContext = (typeof CLUSTER_CONTEXTS)[number];

export type ResourceQuery = {
  resource: string;
  namespaced: boolean;
};

export const GRADE_RESOURCES: ResourceQuery[] = [
  { resource: "nodes", namespaced: false },
  { resource: "namespaces", namespaced: false },
  { resource: "ippools.crd.projectcalico.org", namespaced: false },
  { resource: "ciliumnodes.cilium.io", namespaced: false },
  { resource: "ciliumbgpclusterconfigs.cilium.io", namespaced: false },
  { resource: "ciliumloadbalancerippools.cilium.io", namespaced: false },
  { resource: "ciliumegressgatewaypolicies.cilium.io", namespaced: false },
  { resource: "gatewayclasses.gateway.networking.k8s.io", namespaced: false },
  { resource: "pods", namespaced: true },
  { resource: "services", namespaced: true },
  { resource: "deployments.apps", namespaced: true },
  { resource: "configmaps", namespaced: true },
  { resource: "secrets", namespaced: true },
  { resource: "endpointslices.discovery.k8s.io", namespaced: true },
  { resource: "gateways.gateway.networking.k8s.io", namespaced: true },
  { resource: "httproutes.gateway.networking.k8s.io", namespaced: true },
  { resource: "network-attachment-definitions.k8s.cni.cncf.io", namespaced: true },
  { resource: "inferencepools.inference.networking.k8s.io", namespaced: true },
  { resource: "serviceexports.multicluster.x-k8s.io", namespaced: true },
  { resource: "networkpolicies.networking.k8s.io", namespaced: true },
  { resource: "ciliumnetworkpolicies.cilium.io", namespaced: true },
  { resource: "peerauthentications.security.istio.io", namespaced: true },
  { resource: "authorizationpolicies.security.istio.io", namespaced: true },
];

export function isClusterContext(value: string): value is ClusterContext {
  return (CLUSTER_CONTEXTS as readonly string[]).includes(value);
}

export function kubectlGetArgs(context: ClusterContext, query: ResourceQuery): string[] {
  const args = ["--context", context, "get", query.resource, "-o", "json"];
  if (query.namespaced) args.push("--all-namespaces");
  return args;
}

export function kubectlFailureMessage(stderr: string | undefined, message: string | undefined): string {
  const text = stderr?.trim() || message?.trim() || "kubectl failed";
  return text.slice(0, 500);
}

export function isMissingResourceError(stderr: string): boolean {
  return (
    stderr.includes("doesn't have a resource type") ||
    stderr.includes("no matches for") ||
    stderr.includes("the server could not find the requested resource")
  );
}
