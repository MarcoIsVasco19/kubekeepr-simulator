import type { KubeObject } from "./model.ts";

/** Label that names a node the way the tasks do (`node1`, `node2`, `node3`). */
export const NODE_ALIAS_LABEL = "ckne.lab/node";

export function nodeAlias(obj: KubeObject | undefined): string | undefined {
  const value = obj?.metadata.labels?.[NODE_ALIAS_LABEL];
  return value && value.length > 0 ? value : undefined;
}

/**
 * kind and minikube name nodes `cluster1-control-plane`, `minikube-m02`, and so on.
 * Tasks address `node1`–`node3`. When the alias label is present, grading and the
 * simulator both use that name.
 */
export function withLogicalNodeName<T extends KubeObject>(obj: T): T {
  if (obj.kind !== "Node" && obj.kind !== "CiliumNode") return obj;
  const alias = nodeAlias(obj);
  if (!alias || alias === obj.metadata.name) return obj;
  return {
    ...obj,
    metadata: {
      ...obj.metadata,
      name: alias,
    },
  };
}
