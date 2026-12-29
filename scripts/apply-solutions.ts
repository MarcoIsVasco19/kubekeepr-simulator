/**
 * Apply the official CKNE solutions with real kubectl.
 * Reuses questions[].solution — the same scripts solve.test.ts grades in the simulator.
 *
 * Simulator paths under /opt/course are rewritten to local/workspace/opt/course.
 */
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { questions } from "../src/lib/exam/questions.ts";
import { materializeWorkspace, projectRoot } from "../src/lib/exam/local/materialize.ts";

const COURSE_PREFIX = "local/workspace/opt/course/";

export function liveSolution(script: string): string {
  return script
    .split("\n")
    .filter((line) => !line.startsWith("# Local cluster mode:"))
    .join("\n")
    .replaceAll("/opt/course/", COURSE_PREFIX);
}

export function applyOfficialSolutions(root = projectRoot()): void {
  materializeWorkspace(root);
  for (const question of questions) {
    const script = liveSolution(question.solution);
    console.log(`Applying task ${question.n}: ${question.title}`);
    const result = spawnSync("bash", ["-lc", `set -euo pipefail\n${script}`], {
      cwd: root,
      stdio: "inherit",
      env: process.env,
    });
    if (result.status !== 0) {
      throw new Error(`solution for task ${question.n} (${question.id}) failed with exit ${result.status}`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    applyOfficialSolutions();
  } catch (error) {
    console.error(error instanceof Error ? error.message : "apply solutions failed");
    process.exit(1);
  }
}
