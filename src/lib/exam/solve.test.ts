import assert from "node:assert/strict";
import test from "node:test";
import { execScript } from "../sim/engine.ts";
import { createShell } from "../sim/seed.ts";
import { DOMAINS, questions } from "./questions.ts";

test("weights cover the five CKNE domains exactly", () => {
  assert.equal(
    questions.reduce((sum, q) => sum + q.weight, 0),
    100,
  );
  assert.equal(questions.length, 20);
  for (const domain of DOMAINS) {
    const got = questions.filter((q) => q.domain === domain.id).reduce((sum, q) => sum + q.weight, 0);
    assert.equal(got, domain.weight, domain.name);
  }
});

test("official solution scripts satisfy every check", () => {
  let shell = createShell();
  for (const question of questions) {
    shell = execScript(shell, question.solution);
    const failed = question.grade(shell).filter((check) => !check.ok);
    assert.deepEqual(
      failed.map((check) => check.label),
      [],
      `${question.n} ${question.title}`,
    );
  }
});

test("a fresh cluster does not already pass the tasks", () => {
  const shell = createShell();
  for (const question of questions) {
    const checks = question.grade(shell);
    assert.ok(
      checks.some((check) => !check.ok),
      `${question.title} was already solved in the seed`,
    );
  }
});

test("task 10 accepts only an InferencePool in the v1 shape", () => {
  const question = questions.find((q) => q.id === "llm")!;
  const poolOk = (from: string, to: string) => {
    assert.ok(question.solution.includes(from), from);
    return question.grade(execScript(createShell(), question.solution.replace(from, to)))[0].ok;
  };
  const version = "inference.networking.k8s.io/v1\n";
  const old = "inference.networking.k8s.io/v1alpha2\n";
  const ports = "  targetPorts:\n  - number: 8000\n";

  assert.ok(poolOk(ports, `${ports}  endpointPickerRef:\n    name: vllm-epp\n    port:\n      number: 9002\n`));
  assert.ok(!poolOk(version, old), "v1alpha2 with the v1 fields");
  assert.ok(!poolOk(ports, "  targetPortNumber: 8000\n"), "v1 with the v1alpha2 port field");
  assert.ok(!poolOk(ports, "  targetPorts:\n  - number: 80\n"), "wrong port");
  assert.ok(!poolOk(ports, `${ports}  - number: 80\n`), "an extra port");
});
