import { asArray, asRecord, type Cluster, type KubeObject, type World } from "../../sim/model.ts";
import { withLogicalNodeName } from "../../sim/nodes.ts";
import { CLUSTER_CONTEXTS } from "./resources.ts";

function isObject(value: unknown): value is KubeObject {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rec = value as KubeObject;
  return typeof rec.kind === "string" && typeof rec.metadata?.name === "string";
}

function decodeB64(value: string): string {
  return Buffer.from(value, "base64").toString("utf8");
}

/**
 * kubectl returns Secret values in `data` (base64). The grader reads `stringData`,
 * which is what the simulator stores after `kubectl create secret tls`.
 */
export function normalizeObject(raw: KubeObject): KubeObject {
  const copy = structuredClone(raw);
  const meta = copy.metadata as KubeObject["metadata"] & {
    managedFields?: unknown;
    resourceVersion?: string;
    uid?: string;
    generation?: number;
    creationTimestamp?: string;
  };
  delete meta.managedFields;
  delete meta.resourceVersion;
  delete meta.uid;
  delete meta.generation;
  delete meta.creationTimestamp;

  if (copy.kind === "Secret") {
    const data = (copy.data ?? {}) as Record<string, string>;
    const stringData: Record<string, string> = { ...(copy.stringData ?? {}) };
    for (const [key, value] of Object.entries(data)) {
      if (stringData[key] === undefined && typeof value === "string") {
        stringData[key] = decodeB64(value);
      }
    }
    copy.stringData = stringData;
  }
  return copy;
}

export function itemsFromList(payload: unknown): KubeObject[] {
  return asArray(asRecord(payload).items).filter(isObject);
}

export function worldFromClusterObjects(clusters: Record<string, KubeObject[]>): World {
  const built: Record<string, Cluster> = {};
  for (const ctx of CLUSTER_CONTEXTS) {
    const objects = (clusters[ctx] ?? []).map((item) => withLogicalNodeName(normalizeObject(item)));
    built[ctx] = { objects, ipSeq: 0 };
  }
  return {
    contexts: [...CLUSTER_CONTEXTS],
    current: "cluster1",
    clusters: built,
    files: {},
    cwd: "/home/candidate",
  };
}
