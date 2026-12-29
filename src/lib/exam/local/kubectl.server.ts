import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { KubeObject, World } from "../../sim/model.ts";
import { itemsFromList, worldFromClusterObjects } from "./load.ts";
import {
  CLUSTER_CONTEXTS,
  GRADE_RESOURCES,
  isMissingResourceError,
  kubectlFailureMessage,
  kubectlGetArgs,
  type ClusterContext,
} from "./resources.ts";

const execFileAsync = promisify(execFile);

const EMPTY_LIST = '{"items":[]}';

export async function kubectl(args: string[], opts?: { allowMissing?: boolean }): Promise<string> {
  try {
    const { stdout } = await execFileAsync("kubectl", args, {
      maxBuffer: 32 * 1024 * 1024,
      timeout: 30_000,
      env: process.env,
    });
    return stdout;
  } catch (error) {
    const failed = error as { stderr?: string; message?: string };
    const stderr = kubectlFailureMessage(failed.stderr, failed.message);
    if (opts?.allowMissing && isMissingResourceError(stderr)) return EMPTY_LIST;
    if (stderr.includes("ENOENT")) {
      throw new Error("kubectl is not on PATH. Install it, then run npm run local:up.");
    }
    throw new Error(stderr);
  }
}

export async function loadContext(context: ClusterContext): Promise<KubeObject[]> {
  const objects: KubeObject[] = [];
  for (const query of GRADE_RESOURCES) {
    const stdout = await kubectl(kubectlGetArgs(context, query), { allowMissing: true });
    objects.push(...itemsFromList(JSON.parse(stdout) as unknown));
  }
  return objects;
}

/** Read cluster1 and cluster2 with a fixed set of `kubectl get` calls. No shell. */
export async function loadWorldFromKubectl(): Promise<World> {
  const names = (await kubectl(["config", "get-contexts", "-o", "name"])).split(/\s+/).filter(Boolean);
  for (const context of CLUSTER_CONTEXTS) {
    if (!names.includes(context)) {
      throw new Error(`kubeconfig is missing context ${context}. Run npm run local:up.`);
    }
  }
  const clusters: Record<string, KubeObject[]> = {};
  for (const context of CLUSTER_CONTEXTS) {
    clusters[context] = await loadContext(context);
  }
  return worldFromClusterObjects(clusters);
}
