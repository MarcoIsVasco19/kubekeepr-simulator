import { dump } from "js-yaml";
import type { KubeObject } from "../../sim/model.ts";
import { createShell } from "../../sim/seed.ts";
import { CLUSTER_CONTEXTS, type ClusterContext } from "./resources.ts";

function skip(obj: KubeObject): boolean {
  if (obj.kind === "Node") return true;
  if (obj.kind === "Service" && obj.metadata.name === "kube-dns") return true;
  if (obj.kind === "Namespace" && (obj.metadata.name === "default" || obj.metadata.name === "kube-system")) {
    return true;
  }
  return false;
}

/** Drop fields a real API rejects or that pin pods to simulator node names. */
export function forApply(obj: KubeObject): KubeObject {
  const copy = structuredClone(obj);
  delete copy.status;
  if (copy.kind === "Pod" && copy.spec) delete copy.spec.nodeName;
  if (copy.kind === "Service" && copy.spec && copy.spec.clusterIP !== "None") {
    delete copy.spec.clusterIP;
  }
  return copy;
}

export function seedObjects(context: ClusterContext): KubeObject[] {
  return createShell().world.clusters[context].objects.filter((obj) => !skip(obj)).map(forApply);
}

export function labNamespaces(context: ClusterContext): string[] {
  return seedObjects(context)
    .filter((obj) => obj.kind === "Namespace")
    .map((obj) => obj.metadata.name);
}

export function seedManifest(context: ClusterContext): string {
  return seedObjects(context)
    .map((obj) => dump(obj, { noRefs: true }).trimEnd())
    .join("\n---\n")
    .concat("\n");
}

export function parseClusterArg(value: string | undefined): ClusterContext {
  if (value && (CLUSTER_CONTEXTS as readonly string[]).includes(value)) return value as ClusterContext;
  throw new Error("usage: emit-seed.ts <cluster1|cluster2> [--namespaces]");
}
