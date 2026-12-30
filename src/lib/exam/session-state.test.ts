import assert from "node:assert/strict";
import { test } from "node:test";
import type { GradeReport } from "./local/grade.ts";
import { isLive, minutesLeft, sessionPhase, sessionRuntime, timeWarning } from "./session-state.ts";
import type { Runtime, Session } from "./store.ts";

const report: GradeReport = { score: 40, passMark: 66, passed: false, tasks: [] };
const minute = 60_000;

function session(patch: Partial<Session>): Session {
  return { runtime: "desktop", deadline: 1_000, endedAt: null, localReport: null, ...patch } as Session;
}

test("saved sessions keep their runtime, and unknown ones use the simulator", () => {
  for (const runtime of ["sim", "local", "desktop"] as const) {
    assert.equal(sessionRuntime(session({ runtime })), runtime);
  }
  assert.equal(sessionRuntime(session({ runtime: undefined })), "sim");
  assert.equal(sessionRuntime(session({ runtime: "future" as Runtime })), "sim");
  assert.deepEqual((["sim", "local", "desktop"] as const).map(isLive), [false, true, true]);
});

test("a session is open until its deadline, and practice has none", () => {
  for (const runtime of ["sim", "local", "desktop"] as const) {
    assert.equal(sessionPhase(session({ runtime }), 999), "open");
    assert.equal(sessionPhase(session({ runtime, deadline: null }), 1e15), "open");
  }
});

test("a live session must be graded at expiry, however late the page is opened", () => {
  for (const runtime of ["local", "desktop"] as const) {
    assert.equal(sessionPhase(session({ runtime }), 1_000), "grade");
    assert.equal(sessionPhase(session({ runtime }), 1e15), "grade");
    // A check made while working is not the final score.
    assert.equal(sessionPhase(session({ runtime, localReport: report }), 1_000), "grade");
    assert.equal(sessionPhase(session({ runtime, localReport: report, endedAt: 1_005 }), 1_010), "ended");
    // Saved by the version that ended without reading the clusters.
    assert.equal(sessionPhase(session({ runtime, endedAt: 1_005 }), 1_010), "grade");
  }
});

test("the simulator holds its own state, so expiry ends it at once", () => {
  assert.equal(sessionPhase(session({ runtime: "sim" }), 1_000), "ended");
  assert.equal(sessionPhase(session({ runtime: "sim", endedAt: 500 }), 600), "ended");
});

test("minutes round up and never go negative", () => {
  assert.deepEqual([120 * minute, 90_001, minute, 1, 0, -5].map(minutesLeft), [120, 2, 1, 1, 0, 0]);
});

test("warnings start at 30, 15 and 5 minutes", () => {
  assert.equal(timeWarning(30 * minute + 1), null);
  assert.equal(timeWarning(30 * minute), 30);
  assert.equal(timeWarning(15 * minute + 1), 30);
  assert.equal(timeWarning(15 * minute), 15);
  assert.equal(timeWarning(5 * minute), 5);
  assert.equal(timeWarning(0), 5);
});
