import { createServerFn } from "@tanstack/react-start";

export type LocalGradeResponse = { ok: true; worldJson: string } | { ok: false; error: string };

/**
 * Grade the live kubeconfig contexts `cluster1` and `cluster2`.
 * The handler takes no input and only runs a fixed list of `kubectl get` calls.
 * The world is JSON because cluster objects are open-ended maps.
 */
export const gradeLocalClusters = createServerFn({ method: "POST" }).handler(
  async (): Promise<LocalGradeResponse> => {
    try {
      const { loadWorldFromKubectl } = await import("./local/kubectl.server.ts");
      const world = await loadWorldFromKubectl();
      return { ok: true, worldJson: JSON.stringify(world) };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not read the local clusters";
      return { ok: false, error: message.slice(0, 500) };
    }
  },
);
