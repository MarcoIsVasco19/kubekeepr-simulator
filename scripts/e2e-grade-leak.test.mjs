import assert from "node:assert/strict";
import test from "node:test";
import { findGradeLeak } from "./e2e-grade-leak.mjs";

function tanstackObject(entries) {
  return {
    t: 10,
    p: {
      k: Object.keys(entries),
      v: Object.values(entries),
    },
  };
}

function tanstackString(value) {
  return { t: 1, s: value };
}

const cleanPayload = JSON.stringify(
  tanstackObject({
    ok: { t: 2, s: 2 },
    report: tanstackObject({
      score: { t: 0, s: 100 },
      checks: { t: 9, a: [] },
    }),
  }),
);

test("a clean TanStack grade payload does not look like a leak", () => {
  assert.equal(findGradeLeak(cleanPayload), null);
  assert.equal(
    findGradeLeak(JSON.stringify({ ok: true, report: { score: 100, tasks: [{ checks: [] }] } })),
    null,
  );
});

test("a TanStack payload leaks when a Secret carries data or stringData", () => {
  const withData = JSON.stringify(
    tanstackObject({
      ok: { t: 2, s: 2 },
      report: tanstackObject({
        leaked: tanstackObject({
          kind: tanstackString("Secret"),
          data: tanstackObject({ "tls.crt": tanstackString("abc") }),
        }),
      }),
    }),
  );
  const withStringData = JSON.stringify({
    ok: true,
    report: { nested: { kind: "Secret", stringData: { "tls.crt": "redacted" } } },
  });
  assert.equal(findGradeLeak(withData), "Secret data");
  assert.equal(findGradeLeak(withStringData), "Secret data");
});

test("a payload leaks when an object has apiVersion, kind, and metadata", () => {
  const encoded = JSON.stringify(
    tanstackObject({
      report: tanstackObject({
        item: tanstackObject({
          apiVersion: tanstackString("v1"),
          kind: tanstackString("Node"),
          metadata: tanstackObject({ name: tanstackString("node1") }),
        }),
      }),
    }),
  );
  assert.equal(findGradeLeak(encoded), "cluster object");
  assert.equal(
    findGradeLeak(JSON.stringify({ apiVersion: "v1", kind: "Pod", metadata: { name: "upf" } })),
    "cluster object",
  );
});

test("marker strings fail in parsed and unparseable payloads", () => {
  assert.equal(findGradeLeak(JSON.stringify({ note: "CKNELAB-SHOP-CERT" })), "CKNELAB-SHOP-CERT");
  assert.equal(findGradeLeak("not-json CKNELAB-SHOP-KEY"), "CKNELAB-SHOP-KEY");
  assert.equal(findGradeLeak('not-json "kind":"Secret"'), '"kind":"Secret"');
  assert.equal(findGradeLeak("not-json and otherwise clean"), null);
});
