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
  const crt = "-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----\n";
  const key = "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n";
  assert.equal(findGradeLeak(JSON.stringify({ note: crt })), "BEGIN CERTIFICATE");
  assert.equal(findGradeLeak(`not-json ${key}`), "BEGIN PRIVATE KEY");
  for (const pem of [crt, key]) {
    const encoded = Buffer.from(pem).toString("base64");
    assert.equal(findGradeLeak(JSON.stringify({ note: encoded })), "LS0tLS1CRUdJTi");
    assert.equal(findGradeLeak(`not-json ${encoded}`), "LS0tLS1CRUdJTi");
  }
  assert.equal(findGradeLeak('not-json "kind":"Secret"'), '"kind":"Secret"');
  assert.equal(findGradeLeak("not-json and otherwise clean"), null);
});
