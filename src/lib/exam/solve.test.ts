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
