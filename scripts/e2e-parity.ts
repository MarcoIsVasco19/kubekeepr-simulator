/**
 * Grade the solved simulator and the live clusters, then compare per-task results.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { execScript } from "../src/lib/sim/engine.ts";
import { createShell } from "../src/lib/sim/seed.ts";
import { questions } from "../src/lib/exam/questions.ts";
import { gradeWorld, type GradeReport } from "../src/lib/exam/local/grade.ts";
import { loadWorldFromKubectl } from "../src/lib/exam/local/kubectl.server.ts";

function summarize(report: GradeReport) {
  return report.tasks.map((task) => ({
    id: task.id,
    n: task.n,
    earned: task.earned,
    checks: task.checks.map((check) => ({ label: check.label, ok: check.ok })),
  }));
}

async function main(): Promise<void> {
  let shell = createShell();
  for (const question of questions) shell = execScript(shell, question.solution);
  const simulator = gradeWorld(shell.world);
  const live = gradeWorld(await loadWorldFromKubectl());
  const left = summarize(simulator);
  const right = summarize(live);
  const out = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : undefined;
  const payload = { simulator: { score: simulator.score, tasks: left }, live: { score: live.score, tasks: right } };
  const text = JSON.stringify(payload, null, 2);
  console.log(text);
  if (out) {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, `${text}\n`);
  }
  if (simulator.score !== live.score) {
    throw new Error(`parity score mismatch: simulator ${simulator.score} vs live ${live.score}`);
  }
  const diffs: string[] = [];
  for (let i = 0; i < left.length; i++) {
    if (JSON.stringify(left[i]) !== JSON.stringify(right[i])) {
      diffs.push(`task ${left[i]?.n}: simulator ${JSON.stringify(left[i])} vs live ${JSON.stringify(right[i])}`);
    }
  }
  if (diffs.length > 0) {
    throw new Error(`parity mismatch:\n${diffs.join("\n")}`);
  }
  console.log("parity ok: simulator and live cluster grades match");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "parity check failed");
    process.exit(1);
  });
}
