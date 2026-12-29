import type { World } from "../../sim/model.ts";
import { gradeWorld, type GradeReport } from "./grade.ts";

export const LOCAL_GRADE_DISABLED =
  "Local cluster grading is disabled. Set CKNE_LOCAL=1 on the server to grade kubeconfig contexts cluster1 and cluster2.";

export type LocalGradeResponse = { ok: true; report: GradeReport } | { ok: false; error: string };

type GradeEnv = { NODE_ENV?: string; CKNE_LOCAL?: string };

/**
 * On in development so `npm run dev` can grade a local kubeconfig.
 * Off in production unless CKNE_LOCAL=1 is set explicitly.
 */
export function localGradingEnabled(env: GradeEnv): boolean {
  if (env.CKNE_LOCAL === "1") return true;
  return env.NODE_ENV !== "production";
}

/** Grade a world and return the score only. Cluster objects never leave this function. */
export async function runLocalGrade(env: GradeEnv, load: () => Promise<World>): Promise<LocalGradeResponse> {
  if (!localGradingEnabled(env)) {
    return { ok: false, error: LOCAL_GRADE_DISABLED };
  }
  return { ok: true, report: gradeWorld(await load()) };
}
