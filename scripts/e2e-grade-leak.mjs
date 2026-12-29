/**
 * Leak checks for local-grade HTTP responses.
 * Production server functions may arrive as plain JSON or as a TanStack Start payload.
 */

// PEM headers, plus "-----BEGIN " in base64, which is how Secret data carries them.
const MARKERS = ["BEGIN CERTIFICATE", "BEGIN PRIVATE KEY", "LS0tLS1CRUdJTi"];
const FALLBACK_NEEDLES = [
  "stringData",
  '"kind":"Secret"',
  '"kind": "Secret"',
];

function scalar(value) {
  if (value && typeof value === "object" && "s" in value && (value.t === 0 || value.t === 1 || value.t === 2)) {
    return value.s;
  }
  return value;
}

function plainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (value.t === 10 && value.p && Array.isArray(value.p.k) && Array.isArray(value.p.v)) {
    const obj = {};
    value.p.k.forEach((key, index) => {
      obj[key] = value.p.v[index];
    });
    return obj;
  }
  if (!("t" in value && "p" in value)) return value;
  return null;
}

function childrenOf(value) {
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) return value;
  if (value.t === 9 && Array.isArray(value.a)) return value.a;
  const plain = plainObject(value);
  if (plain) return Object.values(plain);
  return Object.values(value);
}

function leakInValue(value, seen) {
  if (typeof value === "string") {
    for (const marker of MARKERS) {
      if (value.includes(marker)) return marker;
    }
    return null;
  }
  if (!value || typeof value !== "object") return null;
  if (seen.has(value)) return null;
  seen.add(value);

  const plain = plainObject(value);
  if (plain) {
    const kind = scalar(plain.kind);
    if (kind === "Secret" && ("data" in plain || "stringData" in plain)) {
      return "Secret data";
    }
    if ("apiVersion" in plain && "kind" in plain && "metadata" in plain) {
      return "cluster object";
    }
  }

  for (const child of childrenOf(value)) {
    const leak = leakInValue(child, seen);
    if (leak) return leak;
  }
  return null;
}

/** Return a short reason when a grade response leaks cluster material, otherwise null. */
export function findGradeLeak(body) {
  const text = String(body ?? "");
  for (const marker of MARKERS) {
    if (text.includes(marker)) return marker;
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    for (const needle of FALLBACK_NEEDLES) {
      if (text.includes(needle)) return needle;
    }
    return null;
  }

  return leakInValue(parsed, new Set());
}
