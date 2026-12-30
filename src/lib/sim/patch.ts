/**
 * The three `kubectl patch --type` strategies and the `kubectl apply` merge, plus the API server
 * checks a change commonly trips.
 * Everything here is pure: inputs are never mutated, and a rejected change throws PatchError.
 */
import { type KubeObject, asArray, asRecord } from "./model.ts";

export const PATCH_TYPES = ["json", "merge", "strategic"] as const;
export type PatchType = (typeof PATCH_TYPES)[number];

/** Carries the full line kubectl would print. */
export class PatchError extends Error {}

type Rec = Record<string, unknown>;

const REJECTED =
  "The request is invalid: the server rejected our request due to an error in our request";

function isRecord(value: unknown): value is Rec {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function jsonTypeName(value: unknown): string {
  if (Array.isArray(value)) return "array";
  if (typeof value === "boolean") return "bool";
  return typeof value;
}

function requireObjectPatch(patch: unknown): Rec {
  if (isRecord(patch)) return patch;
  throw new PatchError(
    `Error from server (BadRequest): error decoding patch: json: cannot unmarshal ${jsonTypeName(patch)} into Go value of type map[string]interface {}`,
  );
}

/** RFC 7386: objects merge, null deletes, everything else (arrays included) is replaced. */
function mergeValue(base: unknown, patch: unknown): unknown {
  if (!isRecord(patch)) return patch;
  const result: Rec = isRecord(base) ? { ...base } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete result[key];
    else result[key] = mergeValue(result[key], value);
  }
  return result;
}

export function mergePatch(base: KubeObject, patch: unknown): KubeObject {
  return mergeValue(base, requireObjectPatch(patch)) as KubeObject;
}

/** Lists Kubernetes merges by key. Every other list is atomic, so a patch replaces it. */
const MERGE_KEYS: Record<string, string> = {
  containers: "name",
  initContainers: "name",
  env: "name",
  volumes: "name",
  imagePullSecrets: "name",
  volumeMounts: "mountPath",
};

/** Where each built-in workload keeps its pod spec. */
const POD_SPEC_PATH: Record<string, string> = {
  Pod: "spec",
  Deployment: "spec.template.spec",
  DaemonSet: "spec.template.spec",
  StatefulSet: "spec.template.spec",
  ReplicaSet: "spec.template.spec",
  Job: "spec.template.spec",
  CronJob: "spec.jobTemplate.spec.template.spec",
};

function mergeKeyFor(field: string, kind: string): string | undefined {
  if (field === "ports") {
    if (kind === "Service") return "port";
    // Elsewhere, such as in an EndpointSlice, a ports list is atomic.
    return Object.hasOwn(POD_SPEC_PATH, kind) ? "containerPort" : undefined;
  }
  return Object.hasOwn(MERGE_KEYS, field) ? MERGE_KEYS[field] : undefined;
}

/** Go's %v formatting, which the API server uses when it quotes a bad list item. */
function goFormat(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(goFormat).join(" ")}]`;
  if (isRecord(value)) {
    const entries = Object.keys(value)
      .sort()
      .map((key) => `${key}:${goFormat(value[key])}`);
    return `map[${entries.join(" ")}]`;
  }
  return value === null ? "<nil>" : String(value);
}

function strategicList(
  base: unknown[],
  patch: unknown[],
  mergeKey: string,
  kind: string,
): unknown[] {
  const keyOf = (item: unknown) => asRecord(item)[mergeKey];
  const patched = patch.map((item) => {
    const key = keyOf(item);
    if (key === undefined || key === null) {
      // Let a directive report itself rather than a missing key.
      strategicValue(undefined, item, kind);
      throw new PatchError(
        `Error from server: map: ${goFormat(item)} does not contain declared merge key: ${mergeKey}`,
      );
    }
    const index = base.findIndex((existing) => keyOf(existing) === key);
    return { index, value: strategicValue(base[index], item, kind) };
  });
  const untouched = base
    .map((value, index) => ({ index, value }))
    .filter(({ index }) => !patched.some((item) => item.index === index));

  // Existing items keep their relative order; a new item goes ahead of the next untouched one.
  const result: unknown[] = [];
  let next = 0;
  for (const item of patched) {
    while (item.index >= 0 && next < untouched.length && untouched[next].index < item.index) {
      result.push(untouched[next++].value);
    }
    result.push(item.value);
  }
  return [...result, ...untouched.slice(next).map((item) => item.value)];
}

function strategicValue(base: unknown, patch: unknown, kind: string, field = ""): unknown {
  if (Array.isArray(patch)) {
    const mergeKey = mergeKeyFor(field, kind);
    return mergeKey ? strategicList(asArray(base), patch, mergeKey, kind) : patch;
  }
  if (!isRecord(patch)) return patch;
  const result: Rec = isRecord(base) ? { ...base } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (/^\$(patch|retainKeys|setElementOrder|deleteFromPrimitiveList)\b/.test(key)) {
      throw new PatchError(`error: the ${key} directive is not supported in this lab`);
    }
    if (value === null) delete result[key];
    else result[key] = strategicValue(result[key], value, kind, key);
  }
  return result;
}

export function strategicPatch(base: KubeObject, patch: unknown): KubeObject {
  return strategicValue(base, requireObjectPatch(patch), base.kind) as KubeObject;
}

/**
 * Built-in API groups with a dot in their name. A `.k8s.io` suffix is not enough to tell:
 * CRDs such as gateway.networking.k8s.io use it too.
 */
const DOTTED_BUILT_IN_GROUPS = new Set([
  "admissionregistration.k8s.io",
  "apiextensions.k8s.io",
  "apiregistration.k8s.io",
  "authentication.k8s.io",
  "authorization.k8s.io",
  "certificates.k8s.io",
  "coordination.k8s.io",
  "discovery.k8s.io",
  "events.k8s.io",
  "flowcontrol.apiserver.k8s.io",
  "networking.k8s.io",
  "node.k8s.io",
  "rbac.authorization.k8s.io",
  "resource.k8s.io",
  "scheduling.k8s.io",
  "storage.k8s.io",
]);

/** The API server only knows merge keys for built-in types, not for custom resources. */
export function supportsStrategic(apiVersion: string): boolean {
  const group = apiVersion.includes("/") ? apiVersion.split("/")[0] : "";
  return !group.includes(".") || DOTTED_BUILT_IN_GROUPS.has(group);
}

export const LAST_APPLIED = "kubectl.kubernetes.io/last-applied-configuration";

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sortKeys(value[key])]),
  );
}

/** Record the manifest on the object, which is how the next apply knows what was dropped. */
function withLastApplied(manifest: KubeObject): KubeObject {
  const annotations = { ...manifest.metadata.annotations };
  delete annotations[LAST_APPLIED];
  const plain = { ...manifest, metadata: { ...manifest.metadata, annotations } };
  const recorded = `${JSON.stringify(sortKeys(plain))}\n`;
  return {
    ...plain,
    metadata: { ...plain.metadata, annotations: { ...annotations, [LAST_APPLIED]: recorded } },
  };
}

function lastApplied(live: KubeObject): unknown {
  try {
    return JSON.parse(live.metadata.annotations?.[LAST_APPLIED] ?? "null");
  } catch {
    return null;
  }
}

/** Remove what the previous manifest set and the next one no longer mentions. */
function prune(
  live: unknown,
  previous: unknown,
  next: unknown,
  keyFor: (field: string) => string | undefined,
  field = "",
): unknown {
  if (isRecord(live) && isRecord(previous) && isRecord(next)) {
    const result: Rec = { ...live };
    for (const key of Object.keys(previous)) {
      if (!Object.hasOwn(next, key)) delete result[key];
      else if (Object.hasOwn(result, key))
        result[key] = prune(result[key], previous[key], next[key], keyFor, key);
    }
    return result;
  }
  const mergeKey = keyFor(field);
  if (!mergeKey || !Array.isArray(live) || !Array.isArray(previous) || !Array.isArray(next))
    return live;
  return live.flatMap((item) => {
    const same = (other: unknown) => asRecord(other)[mergeKey] === asRecord(item)[mergeKey];
    const before = previous.find(same);
    if (before === undefined) return [item];
    const after = next.find(same);
    return after === undefined ? [] : [prune(item, before, after, keyFor)];
  });
}

/** `kubectl apply`: a three-way merge of the previous manifest, the new one and the live object. */
export function applyPatch(live: KubeObject | undefined, manifest: KubeObject): KubeObject {
  const next = withLastApplied(manifest);
  if (!live) return mergeValue({}, next) as KubeObject;
  const strategic = supportsStrategic(manifest.apiVersion);
  const keyFor = (field: string) => (strategic ? mergeKeyFor(field, manifest.kind) : undefined);
  const base = prune(live, lastApplied(live), next, keyFor) as KubeObject;
  return strategic ? strategicPatch(base, next) : mergePatch(base, next);
}

function pointer(path: unknown): string[] {
  if (typeof path !== "string" || !path.startsWith("/")) throw new PatchError(REJECTED);
  return path
    .slice(1)
    .split("/")
    .map((part) => part.replaceAll("~1", "/").replaceAll("~0", "~"));
}

function arrayIndex(token: string, max: number): number {
  const index = /^(0|[1-9]\d*)$/.test(token) ? Number(token) : -1;
  if (index < 0 || index > max) throw new PatchError(REJECTED);
  return index;
}

function readPath(doc: unknown, path: string[]): unknown {
  let node = doc;
  for (const token of path) {
    if (Array.isArray(node)) node = node[arrayIndex(token, node.length - 1)];
    else if (isRecord(node) && Object.hasOwn(node, token)) node = node[token];
    else throw new PatchError(REJECTED);
  }
  return node;
}

function editPath(doc: unknown, path: string[], op: "add" | "remove" | "replace", value?: unknown) {
  const parent = readPath(doc, path.slice(0, -1));
  const token = path[path.length - 1];
  if (Array.isArray(parent)) {
    if (op === "add")
      parent.splice(token === "-" ? parent.length : arrayIndex(token, parent.length), 0, value);
    else if (op === "remove") parent.splice(arrayIndex(token, parent.length - 1), 1);
    else parent[arrayIndex(token, parent.length - 1)] = value;
    return;
  }
  if (!isRecord(parent) || (op !== "add" && !Object.hasOwn(parent, token)))
    throw new PatchError(REJECTED);
  if (op === "remove") delete parent[token];
  else parent[token] = value;
}

export function sameJson(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => sameJson(item, b[i]));
  }
  if (isRecord(a) && isRecord(b)) {
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((key) => Object.hasOwn(b, key) && sameJson(a[key], b[key]))
    );
  }
  return a === b;
}

/** RFC 6902. Works on a copy, so a failing operation leaves nothing half-applied. */
export function jsonPatch(base: KubeObject, ops: unknown): KubeObject {
  if (!Array.isArray(ops)) {
    throw new PatchError(
      `Error from server (BadRequest): error decoding patch: json: cannot unmarshal ${jsonTypeName(ops)} into Go value of type []handlers.jsonPatchOp`,
    );
  }
  const doc = structuredClone(base);
  for (const raw of ops) {
    const op = asRecord(raw);
    const path = pointer(op.path);
    const needsValue = op.op === "add" || op.op === "replace" || op.op === "test";
    if (needsValue && op.value === undefined) throw new PatchError(REJECTED);
    switch (op.op) {
      case "add":
      case "replace":
        editPath(doc, path, op.op, structuredClone(op.value));
        break;
      case "remove":
        editPath(doc, path, "remove");
        break;
      case "test":
        if (!sameJson(readPath(doc, path), op.value)) throw new PatchError(REJECTED);
        break;
      case "copy":
      case "move": {
        const from = pointer(op.from);
        const value = structuredClone(readPath(doc, from));
        if (op.op === "move") editPath(doc, from, "remove");
        editPath(doc, path, "add", value);
        break;
      }
      default:
        throw new PatchError(REJECTED);
    }
  }
  return doc;
}

function containerCauses(podSpec: Rec, path: string): string[] {
  const containers = asArray(podSpec.containers);
  const causes = containers.length === 0 ? [`${path}.containers: Required value`] : [];
  for (const field of ["initContainers", "containers"]) {
    asArray(podSpec[field]).forEach((item, i) => {
      const container = asRecord(item);
      if (!container.name) causes.push(`${path}.${field}[${i}].name: Required value`);
      if (!container.image) causes.push(`${path}.${field}[${i}].image: Required value`);
    });
  }
  return causes;
}

function serviceCauses(spec: Rec): string[] {
  const ports = asArray(spec.ports);
  if (ports.length === 0) {
    return spec.clusterIP === "None" || spec.type === "ExternalName"
      ? []
      : ["spec.ports: Required value"];
  }
  return ports.flatMap((item, i) => {
    const { name, port = 0 } = asRecord(item);
    const causes: string[] = [];
    if (ports.length > 1 && !name) causes.push(`spec.ports[${i}].name: Required value`);
    if (typeof port !== "number" || port < 1 || port > 65535) {
      causes.push(
        `spec.ports[${i}].port: Invalid value: ${goFormat(port)}: must be between 1 and 65535, inclusive`,
      );
    }
    return causes;
  });
}

function invalidCauses(obj: KubeObject): string[] {
  const spec = asRecord(obj.spec);
  if (obj.kind === "Service") return serviceCauses(spec);
  if (!Object.hasOwn(POD_SPEC_PATH, obj.kind)) return [];
  const path = POD_SPEC_PATH[obj.kind];
  const podSpec = path.split(".").reduce<Rec>((node, key) => asRecord(node[key]), obj);
  return containerCauses(podSpec, path);
}

/** Reject an object the API server would call invalid. */
export function validateObject(obj: KubeObject): void {
  const causes = invalidCauses(obj);
  if (causes.length === 0) return;
  const detail =
    causes.length === 1 ? causes[0] : `\n${causes.map((cause) => `* ${cause}`).join("\n")}`;
  throw new PatchError(`The ${obj.kind} "${obj.metadata.name}" is invalid: ${detail}`);
}

/** Reject what the API server would: a changed identity, or an object the change left invalid. */
export function validatePatched(prev: KubeObject, next: KubeObject): void {
  if (next.kind !== prev.kind || next.apiVersion !== prev.apiVersion) {
    throw new PatchError("The request is invalid: patch: apiVersion and kind cannot be changed");
  }
  const { name = "", namespace = "" } = asRecord(next.metadata);
  if (name !== prev.metadata.name) {
    throw new PatchError(
      `Error from server (BadRequest): the name of the object (${String(name)}) does not match the name on the URL (${prev.metadata.name})`,
    );
  }
  if (namespace !== (prev.metadata.namespace ?? "")) {
    throw new PatchError(
      `Error from server (BadRequest): the namespace of the object (${String(namespace)}) does not match the namespace on the URL (${prev.metadata.namespace ?? ""})`,
    );
  }
  validateObject(next);
}
