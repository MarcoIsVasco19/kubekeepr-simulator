/**
 * Run the live grader and assert a score.
 *
 *   node --experimental-strip-types scripts/e2e-grade.ts --score 0 --all-fail --out artifacts/e2e/grade-seed.txt
 *   node --experimental-strip-types scripts/e2e-grade.ts --score 100 --out artifacts/e2e/grade-solved.txt
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { formatReport, gradeWorld } from "../src/lib/exam/local/grade.ts";
import { loadWorldFromKubectl } from "../src/lib/exam/local/kubectl.server.ts";

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  if (index === -1) return undefined;
  return process.argv[index + 1];
}

async function main(): Promise<void> {
  const expected = Number(arg("--score"));
  const out = arg("--out");
  const allFail = process.argv.includes("--all-fail");
  if (!Number.isFinite(expected)) {
    throw new Error("usage: e2e-grade.ts --score <n> [--all-fail] [--out file]");
  }

  const report = gradeWorld(await loadWorldFromKubectl());
  const text = formatReport(report);
  console.log(text);
  if (out) {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, `${text}\n`);
  }

  if (report.score !== expected) {
    throw new Error(`expected score ${expected}/100, got ${report.score}/100`);
  }
  if (allFail) {
    const passed = report.tasks.filter((task) => task.earned > 0);
    if (passed.length > 0) {
      throw new Error(`expected every task to fail, but these scored: ${passed.map((task) => task.n).join(", ")}`);
    }
    if (report.tasks.length !== 20) {
      throw new Error(`expected 20 tasks, got ${report.tasks.length}`);
    }
  }
  if (expected === 100) {
    const failed = report.tasks.filter((task) => task.earned !== task.weight);
    if (failed.length > 0) {
      throw new Error(
        `expected 100/100, failed tasks: ${failed.map((task) => `${task.n} ${task.title}`).join("; ")}`,
      );
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "grade assertion failed");
    process.exit(1);
  });
}
