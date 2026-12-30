/**
 * Grade the solved simulator and the live clusters, then compare per-task results.
 * Also checks that both reject a patch and a manifest without a container image with the same
 * error, and that both merge a partial manifest the same way.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { execLine, execScript } from "../src/lib/sim/engine.ts";
import type { Shell } from "../src/lib/sim/model.ts";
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

const PAY = ["--context", "cluster1", "-n", "pay"];
const IMAGE_LOSS_PATCH = '{"spec":{"template":{"spec":{"containers":[{"name":"app","env":[]}]}}}}';

const deployment = (name: string, spec: object) => ({
  apiVersion: "apps/v1",
  kind: "Deployment",
  metadata: { name, namespace: "pay" },
  spec,
});
const NO_IMAGE = deployment("parity-no-image", {
  selector: { matchLabels: { app: "parity" } },
  template: { metadata: { labels: { app: "parity" } }, spec: { containers: [{ name: "app" }] } },
});
const PARTIAL = deployment("checkout", {
  template: { spec: { containers: [{ name: "app", env: [{ name: "PARITY", value: "1" }] }] } },
});

/** Every live call is a server-side dry run: the API server checks the change but never stores it. */
function liveDryRun(args: string[], input?: string) {
  const result = spawnSync("kubectl", [...PAY, ...args, "--dry-run=server"], { encoding: "utf8", input });
  return { status: result.status, stdout: result.stdout ?? "", stderr: (result.stderr ?? "").trim() };
}

function simulate(shell: Shell, args: string, input?: string) {
  const command = `kubectl ${PAY.join(" ")} ${args}`;
  const first = execLine(shell, input ? `${command} <<'EOF'` : command);
  const result = input ? execLine(execLine(first.shell, input).shell, "EOF") : first;
  const text = (stream: "out" | "err") =>
    result.lines
      .filter((line) => line.stream === stream)
      .map((line) => line.text)
      .join("\n");
  return { stdout: text("out"), stderr: text("err") };
}

function checkRejection(label: string, simulator: string, live: ReturnType<typeof liveDryRun>): void {
  if (live.status === 0 || !simulator || simulator !== live.stderr) {
    throw new Error(`${label} rejection mismatch:\nsimulator: ${simulator}\nlive (exit ${live.status}): ${live.stderr}`);
  }
  console.log(`${label} rejection ok: ${live.stderr}`);
}

function checkRejections(shell: Shell): void {
  const patch = "patch deploy checkout --type=merge -p";
  checkRejection(
    "patch",
    simulate(shell, `${patch} '${IMAGE_LOSS_PATCH}'`).stderr,
    liveDryRun([...patch.split(" "), IMAGE_LOSS_PATCH]),
  );
  const manifest = JSON.stringify(NO_IMAGE);
  checkRejection("apply", simulate(shell, "apply -f -", manifest).stderr, liveDryRun(["apply", "-f", "-"], manifest));
}

function imageAndEnv(json: string): string {
  const { image, env } = JSON.parse(json).spec.template.spec.containers[0];
  return JSON.stringify({ image, env });
}

/** A manifest that leaves the image out must keep the live one. */
function checkPartialApply(shell: Shell): void {
  const manifest = JSON.stringify(PARTIAL);
  const live = liveDryRun(["apply", "-o", "json", "-f", "-"], manifest);
  if (live.status !== 0) throw new Error(`partial apply failed on the live cluster: ${live.stderr}`);
  const right = imageAndEnv(live.stdout);
  const left = imageAndEnv(simulate(shell, "apply -o json --dry-run=server -f -", manifest).stdout);
  if (left !== right) throw new Error(`partial apply mismatch:\nsimulator: ${left}\nlive: ${right}`);
  console.log(`partial apply ok: ${right}`);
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
  checkRejections(shell);
  checkPartialApply(shell);
  console.log("parity ok: simulator and live cluster grades match");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "parity check failed");
    process.exit(1);
  });
}
