/**
 * Apply the official CKNE solutions with real kubectl.
 * Reuses questions[].solution — the same scripts solve.test.ts grades in the simulator.
 *
 * Simulator paths under /opt/course are rewritten to local/workspace/opt/course.
 *
 * With --via-desktop, each script instead runs the way a candidate works: from
 * the exam desktop, over ssh, on ckne1. Paths stay as the task states them.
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

const DESKTOP_SSH = ["compose", "-p", "ckne-exam", "exec", "-T", "-u", "candidate", "desktop", "ssh", "ckne1", "bash", "-se"];

function runSolution(solution: string, root: string, viaDesktop: boolean) {
  if (viaDesktop) {
    return spawnSync("docker", DESKTOP_SSH, {
      cwd: root,
      input: `set -euo pipefail\n${solution}\n`,
      stdio: ["pipe", "inherit", "inherit"],
    });
  }
  return spawnSync("bash", ["-lc", `set -euo pipefail\n${liveSolution(solution)}`], {
    cwd: root,
    stdio: "inherit",
    env: process.env,
  });
}

export function applyOfficialSolutions(root = projectRoot(), viaDesktop = false): void {
  if (!viaDesktop) materializeWorkspace(root);
  for (const question of questions) {
    console.log(`Applying task ${question.n}: ${question.title}`);
    const result = runSolution(question.solution, root, viaDesktop);
    if (result.status !== 0) {
      throw new Error(`solution for task ${question.n} (${question.id}) failed with exit ${result.status}`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    applyOfficialSolutions(projectRoot(), process.argv.includes("--via-desktop"));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "apply solutions failed");
    process.exit(1);
  }
}
