import { createServerFn } from "@tanstack/react-start";
import { LOCAL_GRADE_DISABLED, runLocalGrade, type LocalGradeResponse } from "./local/live-grade.ts";

export type { LocalGradeResponse };
export { LOCAL_GRADE_DISABLED };

/**
 * Grade live contexts cluster1 and cluster2.
 * The handler takes no input, runs only fixed `kubectl get` calls, and returns
 * the score. It does not return cluster objects or Secrets.
 */
export const gradeLocalClusters = createServerFn({ method: "POST" }).handler(
  async (): Promise<LocalGradeResponse> => {
    try {
      return await runLocalGrade(process.env, async () => {
        const { loadWorldFromKubectl } = await import("./local/kubectl.server.ts");
        return loadWorldFromKubectl();
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not read the local clusters";
      return { ok: false, error: message.slice(0, 500) };
    }
  },
);
