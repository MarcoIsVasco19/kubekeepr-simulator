import { dump, loadAll } from "js-yaml";
import {
  NAMESPACED,
  type EditRequest,
  type EditTarget,
  type ExecResult,
  type KubeObject,
  type OutLine,
  type Shell,
  canonicalKind,
  cloneShell,
  findObject,
  labelsMatch,
  listObjects,
  pluralOf,
} from "./model.ts";
import {
  LAST_APPLIED,
  PATCH_TYPES,
  PatchError,
  type PatchType,
  applyPatch,
  jsonPatch,
  mergePatch,
  sameJson,
  strategicPatch,
  supportsStrategic,
  validateObject,
  validatePatched,
} from "./patch.ts";

const VALUE_FLAGS = new Set([
  "namespace",
  "n",
  "output",
  "o",
  "filename",
  "f",
  "selector",
  "l",
  "type",
  "patch",
  "p",
  "context",
  "kubeconfig",
  "container",
  "c",
  "cert",
  "key",
  "from-file",
]);

type Flags = Record<string, string | boolean>;

export function tokenize(input: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (quote) {
      if (c === quote) quote = null;
      else cur += c;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      continue;
    }
    if (c === " " || c === "\t") {
      if (cur) out.push(cur);
      cur = "";
      continue;
    }
    if (c === "\\" && i + 1 < input.length) {
      cur += input[++i];
      continue;
    }
    cur += c;
  }
  if (cur) out.push(cur);
  return out;
}

function expandAlias(shell: Shell, argv: string[]): string[] {
  if (argv.length === 0) return argv;
  const alias = shell.aliases[argv[0]];
  if (!alias) return argv;
  return [...tokenize(alias), ...argv.slice(1)];
}

function extractRedirect(argv: string[]): {
  argv: string[];
  redirect: { path: string; append: boolean } | null;
} {
  const out: string[] = [];
  let redirect: { path: string; append: boolean } | null = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === ">" || a === ">>") {
      const path = argv[i + 1];
      if (!path) break;
      redirect = { path, append: a === ">>" };
      i++;
      continue;
    }
    out.push(a);
  }
  return { argv: out, redirect };
}

function parseFlags(argv: string[]): { flags: Flags; pos: string[] } {
  const flags: Flags = {};
  const pos: string[] = [];
  const take = (key: string, value: string | boolean) => {
    if (key === "n") flags.namespace = value;
    else if (key === "o") flags.output = value;
    else if (key === "f") flags.filename = value;
    else if (key === "l") flags.selector = value;
    else if (key === "p") flags.patch = value;
    else if (key === "A") flags["all-namespaces"] = true;
    else flags[key] = value;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") {
      pos.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith("--")) {
      const body = a.slice(2);
      const eq = body.indexOf("=");
      if (eq >= 0) {
        take(body.slice(0, eq), body.slice(eq + 1));
        continue;
      }
      if (!VALUE_FLAGS.has(body)) {
        take(body, true);
        continue;
      }
      const next = argv[i + 1];
      if (next === undefined) {
        take(body, true);
        continue;
      }
      take(body, next);
      i++;
      continue;
    }
    if (a.startsWith("-") && a.length === 2 && a !== "-") {
      const key = a.slice(1);
      if (key === "A") {
        take("A", true);
        continue;
      }
      if (!VALUE_FLAGS.has(key)) {
        take(key, true);
        continue;
      }
      const next = argv[i + 1];
      if (next === undefined) continue;
      take(key, next);
      i++;
      continue;
    }
    pos.push(a);
  }
  return { flags, pos };
}

function wantsStdin(argv: string[]): boolean {
  const { flags, pos } = parseFlags(argv);
  if (flags.filename === "-") return true;
  return pos.includes("-");
}

function resolvePath(cwd: string, p: string): string {
  const raw = p.startsWith("/") ? p : `${cwd.replace(/\/$/, "")}/${p}`;
  const parts: string[] = [];
  for (const seg of raw.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return `/${parts.join("/")}`;
}

function readFile(shell: Shell, p: string): string | undefined {
  const path = resolvePath(shell.world.cwd, p);
  return shell.world.files[path];
}

function writeFile(shell: Shell, p: string, content: string, append = false) {
  const path = resolvePath(shell.world.cwd, p);
  const prev = shell.world.files[path] ?? "";
  shell.world.files[path] = append ? prev + content : content;
}

function parentDir(path: string): string {
  const i = path.lastIndexOf("/");
  return i <= 0 ? "/" : path.slice(0, i);
}

function baseName(path: string): string {
  const i = path.lastIndexOf("/");
  return path.slice(i + 1);
}

function listDir(shell: Shell, path: string): string[] {
  const dir = path === "/" ? "/" : path.replace(/\/$/, "");
  const names = new Set<string>();
  for (const file of Object.keys(shell.world.files)) {
    if (parentDir(file) === dir) names.add(baseName(file));
    else if (file.startsWith(dir === "/" ? "/" : `${dir}/`)) {
      const rest = file.slice(dir === "/" ? 1 : dir.length + 1);
      const seg = rest.split("/")[0];
      if (seg) names.add(seg);
    }
  }
  return [...names].sort();
}

function err(text: string): OutLine[] {
  return [{ stream: "err", text }];
}

function out(text: string): OutLine[] {
  if (!text) return [];
  return [{ stream: "out", text: text.replace(/\n$/, "") }];
}

function yamlDump(value: unknown): string {
  return dump(value, { noRefs: true, lineWidth: 120, sortKeys: false });
}

function assignClusterIP(shell: Shell, ctx: string, obj: KubeObject, prev?: KubeObject) {
  if (obj.kind !== "Service") return;
  const spec = { ...(obj.spec ?? {}) } as Record<string, unknown>;
  const prevIP = (prev?.spec as { clusterIP?: string } | undefined)?.clusterIP;
  if (spec.clusterIP === undefined) {
    if (prevIP) spec.clusterIP = prevIP;
    else if (spec.type !== "ExternalName") {
      const cluster = shell.world.clusters[ctx];
      cluster.ipSeq += 1;
      spec.clusterIP = `10.96.${Math.floor(cluster.ipSeq / 250)}.${(cluster.ipSeq % 250) + 1}`;
    }
  }
  if (!spec.type) spec.type = "ClusterIP";
  obj.spec = spec;
}

/** Insert `next`, or put it in the place of `prev`. Validate before calling this. */
function store(shell: Shell, ctx: string, next: KubeObject, prev?: KubeObject) {
  assignClusterIP(shell, ctx, next, prev);
  const { objects } = shell.world.clusters[ctx];
  if (prev) objects[objects.indexOf(prev)] = next;
  else objects.push(next);
}

const toBase64 = (text: string) =>
  btoa(Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join(""));
const fromBase64 = (text: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(text), (char) => char.charCodeAt(0)));

/** The lab keeps Secret values both ways: `data` like the API server, `stringData` for the grader. */
function syncSecret(obj: KubeObject): KubeObject {
  if (obj.kind !== "Secret" || (!obj.data && !obj.stringData)) return obj;
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(obj.data ?? {})) {
    try {
      values[key] = fromBase64(value);
    } catch {
      throw new PatchError(
        `Error from server (BadRequest): Secret in version "v1" cannot be handled as a Secret: illegal base64 data in data.${key}`,
      );
    }
  }
  Object.assign(values, obj.stringData);
  const data = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, toBase64(value)]));
  return { ...obj, data, stringData: values };
}

/** The object as the API server would return it. */
function printable(obj: KubeObject): KubeObject {
  if (obj.kind !== "Secret") return obj;
  const { stringData: _, ...rest } = obj;
  return rest as KubeObject;
}

const DRY_RUN_SUFFIX = { none: "", client: " (dry run)", server: " (server dry run)" };
type DryRun = keyof typeof DRY_RUN_SUFFIX;

/** Undefined when the value is not one kubectl accepts. */
function dryRunMode(flags: Flags): DryRun | undefined {
  const value = flags["dry-run"] ?? "none";
  if (value === true || value === "true") return "client";
  if (value === "false") return "none";
  return Object.hasOwn(DRY_RUN_SUFFIX, value as string) ? (value as DryRun) : undefined;
}

/** What a command prints about an object it changed: the object with -o, else one result line. */
function changed(flags: Flags, obj: KubeObject, message: string): OutLine[] {
  if (flags.output === "yaml" || flags.output === "json" || flags.output === "name") {
    return out(renderGet([printable(obj)], flags.output, obj.kind));
  }
  return out(`${message}${DRY_RUN_SUFFIX[dryRunMode(flags) ?? "none"]}`);
}

/** kubectl delete supports no output format but -o name. */
function deleted(flags: Flags, label: string, message: string): OutLine[] {
  return out(flags.output === "name" ? label : `${message}${DRY_RUN_SUFFIX[dryRunMode(flags) ?? "none"]}`);
}

function resourceOf(obj: KubeObject): string {
  const group = obj.apiVersion.includes("/") ? `.${obj.apiVersion.split("/")[0]}` : "";
  return `${pluralOf(obj.kind)}${group}`;
}

function contextOf(shell: Shell, flags: Flags): string {
  const ctx = typeof flags.context === "string" ? flags.context : shell.world.current;
  return ctx;
}

function nsOf(flags: Flags, fallback = "default"): string {
  return typeof flags.namespace === "string" ? flags.namespace : fallback;
}

function parseManifest(text: string): KubeObject[] {
  const docs = loadAll(text) as unknown[];
  const objects: KubeObject[] = [];
  for (const doc of docs) {
    if (doc == null) continue;
    if (typeof doc !== "object" || Array.isArray(doc)) {
      throw new Error("manifest document is not an object");
    }
    const obj = doc as KubeObject;
    if (!obj.kind || !obj.apiVersion || !obj.metadata?.name) {
      throw new Error("manifest must include apiVersion, kind, and metadata.name");
    }
    if (!obj.metadata) obj.metadata = { name: "" };
    objects.push(obj);
  }
  return objects;
}

type FileCommand = "apply" | "create" | "replace";

/** Apply, create or replace one manifest object. Throws PatchError when the server would refuse. */
function submitObject(
  shell: Shell,
  ctx: string,
  cmd: FileCommand,
  raw: KubeObject,
  flags: Flags,
): OutLine[] {
  const manifest = syncSecret(structuredClone(raw));
  if (NAMESPACED.has(manifest.kind)) manifest.metadata.namespace ||= nsOf(flags);
  const { name, namespace } = manifest.metadata;
  const live = findObject(shell.world, ctx, manifest.kind, namespace ?? "", name);
  // With --dry-run=client kubectl never sends the object, so no server check can fail.
  const checked = dryRunMode(flags) !== "client";
  const source = flags.filename === "-" ? "STDIN" : String(flags.filename);
  if (checked && cmd === "create" && live) {
    throw new PatchError(
      `Error from server (AlreadyExists): error when creating "${source}": ${resourceOf(manifest)} "${name}" already exists`,
    );
  }
  if (checked && cmd === "replace" && !live) {
    throw new PatchError(
      `Error from server (NotFound): error when replacing "${source}": ${resourceOf(manifest)} "${name}" not found`,
    );
  }

  const next = cmd === "apply" ? applyPatch(live, manifest) : manifest;
  const lines: OutLine[] = [];
  if (checked && cmd === "apply" && live && live.metadata.annotations?.[LAST_APPLIED] === undefined) {
    lines.push(
      ...err(
        `Warning: resource ${pluralOf(live.kind)}/${name} is missing the ${LAST_APPLIED} annotation which is required by kubectl apply. kubectl apply should only be used on resources created declaratively by either kubectl create --save-config or kubectl apply. The missing annotation will be patched automatically.`,
      ),
    );
  }
  if (checked) validateObject(next);

  let verb = { apply: live ? "configured" : "created", create: "created", replace: "replaced" }[cmd];
  if (checked && cmd === "apply" && live && sameJson(live, next)) verb = "unchanged";
  store(shell, ctx, next, live);
  const where = namespace ? ` -n ${namespace}` : "";
  return [...lines, ...changed(flags, next, `${next.kind.toLowerCase()}/${name}${where} ${verb}`)];
}

function submitObjects(
  shell: Shell,
  ctx: string,
  cmd: FileCommand,
  objects: KubeObject[],
  flags: Flags,
): OutLine[] {
  const lines: OutLine[] = [];
  for (const obj of objects) {
    try {
      const printed = submitObject(shell, ctx, cmd, obj, flags);
      if (flags.output === "yaml" && lines.some((line) => line.stream === "out")) lines.push(...out("---"));
      lines.push(...printed);
    } catch (e) {
      // Like kubectl, carry on with the other objects in the file.
      if (!(e instanceof PatchError)) throw e;
      lines.push(...err(e.message));
    }
  }
  return lines;
}

function selectorMatch(selector: string, labels: Record<string, string> | undefined): boolean {
  return selector.split(",").every((part) => {
    const [k, v] = part.split("=");
    if (!k) return true;
    return labels?.[k] === v;
  });
}

function age(): string {
  return "12m";
}

function pad(value: string, width: number): string {
  const text = value.length > width ? value.slice(0, width) : value;
  return text.padEnd(width, " ");
}

function table(headers: string[], rows: string[][]): string {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)) + 2);
  const line = (cols: string[]) => cols.map((c, i) => pad(c, widths[i] ?? c.length + 2)).join("").trimEnd();
  return [line(headers), ...rows.map(line)].join("\n");
}

function portList(obj: KubeObject): string {
  const ports = ((obj.spec?.ports as { port?: number; protocol?: string; nodePort?: number }[]) ?? []);
  if (ports.length === 0) return "";
  return ports
    .map((p) => {
      const node = p.nodePort ? `:${p.nodePort}` : "";
      return `${p.port}${node}/${p.protocol ?? "TCP"}`.replace("//", "/");
    })
    .join(",");
}

function renderGet(items: KubeObject[], output: string | boolean | undefined, kind: string): string {
  if (items.length === 0) return "";
  if (output === "yaml") {
    if (items.length === 1) return yamlDump(items[0]).trimEnd();
    return yamlDump({
      apiVersion: "v1",
      kind: "List",
      items,
    }).trimEnd();
  }
  if (output === "json") return JSON.stringify(items.length === 1 ? items[0] : { items }, null, 2);
  if (output === "name") return items.map((i) => `${i.kind.toLowerCase()}/${i.metadata.name}`).join("\n");
  if (output === "wide" && kind === "Pod") {
    return table(
      ["NAME", "READY", "STATUS", "RESTARTS", "AGE", "IP", "NODE"],
      items.map((i) => [
        i.metadata.name,
        "1/1",
        String((i.status as { phase?: string } | undefined)?.phase ?? "Running"),
        "0",
        age(),
        String((i.status as { podIP?: string } | undefined)?.podIP ?? "<none>"),
        String((i.spec as { nodeName?: string } | undefined)?.nodeName ?? ""),
      ]),
    );
  }
  if (kind === "Service") {
    return table(
      ["NAME", "TYPE", "CLUSTER-IP", "EXTERNAL-IP", "PORT(S)", "AGE"],
      items.map((i) => {
        const spec = i.spec as { type?: string; clusterIP?: string; externalIPs?: string[] } | undefined;
        return [
          i.metadata.name,
          spec?.type ?? "ClusterIP",
          spec?.clusterIP ?? "None",
          spec?.externalIPs?.[0] ?? "<none>",
          portList(i) || "<none>",
          age(),
        ];
      }),
    );
  }
  if (kind === "Deployment") {
    return table(
      ["NAME", "READY", "UP-TO-DATE", "AVAILABLE", "AGE"],
      items.map((i) => [i.metadata.name, "1/1", "1", "1", age()]),
    );
  }
  if (kind === "Node") {
    return table(
      ["NAME", "STATUS", "ROLES", "AGE", "POD-CIDR"],
      items.map((i) => [
        i.metadata.name,
        "Ready",
        i.metadata.labels?.role ?? "<none>",
        age(),
        String((i.spec as { podCIDR?: string } | undefined)?.podCIDR ?? ""),
      ]),
    );
  }
  if (kind === "Namespace") {
    return table(
      ["NAME", "STATUS", "AGE"],
      items.map((i) => [i.metadata.name, "Active", age()]),
    );
  }
  const showNs = items.some((i) => i.metadata.namespace);
  if (showNs && new Set(items.map((i) => i.metadata.namespace)).size > 1) {
    return table(
      ["NAMESPACE", "NAME", "AGE"],
      items.map((i) => [i.metadata.namespace ?? "", i.metadata.name, age()]),
    );
  }
  return table(
    ["NAME", "AGE"],
    items.map((i) => [i.metadata.name, age()]),
  );
}

function describeObject(obj: KubeObject, clusterObjects: KubeObject[]): string {
  const lines = [
    `Name:         ${obj.metadata.name}`,
    `Namespace:    ${obj.metadata.namespace ?? "<cluster>"}`,
    `Kind:         ${obj.kind}`,
    `Labels:       ${obj.metadata.labels ? Object.entries(obj.metadata.labels).map(([k, v]) => `${k}=${v}`).join(",") : "<none>"}`,
    `Annotations:  ${
      obj.metadata.annotations
        ? Object.entries(obj.metadata.annotations)
            .filter(([k]) => k !== LAST_APPLIED)
            .map(([k, v]) => `${k}=${v}`)
            .join(",") || "<none>"
        : "<none>"
    }`,
  ];
  if (obj.kind === "Service") {
    const spec = obj.spec as {
      selector?: Record<string, string>;
      clusterIP?: string;
      type?: string;
      ports?: { port?: number; targetPort?: number | string }[];
    };
    lines.push(`Type:         ${spec?.type ?? "ClusterIP"}`);
    lines.push(`IP:           ${spec?.clusterIP ?? ""}`);
    lines.push(`Selector:     ${spec?.selector ? Object.entries(spec.selector).map(([k, v]) => `${k}=${v}`).join(",") : "<none>"}`);
    const pods = clusterObjects.filter(
      (p) =>
        p.kind === "Pod" &&
        p.metadata.namespace === obj.metadata.namespace &&
        labelsMatch(spec?.selector, p.metadata.labels),
    );
    const ports = spec?.ports ?? [];
    if (!spec?.selector) lines.push("Endpoints:    <manual — service has no selector>");
    else if (pods.length === 0) lines.push("Endpoints:    <none>");
    else {
      const eps = pods.flatMap((p) =>
        ports.map((port) => `${(p.status as { podIP?: string })?.podIP ?? "?"}:${port.targetPort ?? port.port}`),
      );
      lines.push(`Endpoints:    ${eps.join(", ")}`);
    }
  }
  if (obj.kind === "Node") {
    lines.push(`PodCIDR:      ${String((obj.spec as { podCIDR?: string } | undefined)?.podCIDR ?? "")}`);
  }
  lines.push("---");
  lines.push(yamlDump(obj).trimEnd());
  return lines.join("\n");
}

type KubectlResult = { lines: OutLine[]; edit?: EditRequest };

const CHANGING_COMMANDS = new Set(["apply", "create", "replace", "delete", "patch", "label", "annotate"]);

function kubectl(shell: Shell, argv: string[], stdin: string | null): KubectlResult {
  const { flags, pos } = parseFlags(argv.slice(1));
  if (flags["dry-run"] === undefined) return runKubectl(shell, flags, pos, stdin);
  if (!CHANGING_COMMANDS.has(pos[0])) return { lines: err("error: unknown flag: --dry-run") };
  const mode = dryRunMode(flags);
  if (!mode) {
    return {
      lines: err(`error: Invalid dry-run value (${flags["dry-run"]}). Must be "none", "server", or "client".`),
    };
  }
  // A dry run works on a copy that is thrown away, so no command can store anything.
  return runKubectl(mode === "none" ? shell : cloneShell(shell), flags, pos, stdin);
}

function runKubectl(shell: Shell, flags: Flags, pos: string[], stdin: string | null): KubectlResult {
  const ctx = contextOf(shell, flags);
  if (!shell.world.clusters[ctx]) return { lines: err(`error: no context exists with the name: "${ctx}"`) };
  const cmd = pos[0] ?? "";

  if (cmd === "config") {
    const sub = pos[1];
    if (sub === "current-context" || sub === "get-contexts") {
      if (sub === "current-context") return { lines: out(shell.world.current) };
      const rows = shell.world.contexts.map((name) => [
        name === shell.world.current ? "*" : "",
        name,
        name,
        "candidate",
      ]);
      return { lines: out(table(["CURRENT", "NAME", "CLUSTER", "AUTHINFO"], rows)) };
    }
    if (sub === "use-context") {
      const name = pos[2];
      if (!name || !shell.world.clusters[name]) return { lines: err(`error: no context exists with the name: "${name ?? ""}"`) };
      shell.world.current = name;
      return { lines: out(`Switched to context "${name}".`) };
    }
    return { lines: err("error: supported config commands: get-contexts, current-context, use-context") };
  }

  if (cmd === "api-resources") {
    return {
      lines: out(
        [
          "pods po",
          "services svc",
          "deployments deploy",
          "configmaps cm",
          "namespaces ns",
          "nodes node",
          "secrets",
          "networkpolicies netpol",
          "ciliumnetworkpolicies cnp",
          "endpointslices",
          "gateways gw",
          "httproutes",
          "inferencepools",
          "ippools",
          "networkattachmentdefinitions",
          "ciliumegressgatewaypolicies",
          "ciliumbgpclusterconfigs",
          "ciliumloadbalancerippools",
          "serviceexports",
          "peerauthentications",
          "authorizationpolicies",
        ].join("\n"),
      ),
    };
  }

  if (cmd === "version" || cmd === "cluster-info") {
    return {
      lines: out(
        "Kubernetes control plane is running at https://10.0.0.1:6443\nCoreDNS is running at https://10.0.0.1:6443/api/v1/namespaces/kube-system/services/kube-dns:dns/proxy",
      ),
    };
  }

  if (!cmd || cmd === "help") {
    return { lines: out("kubectl controls the CKNE track clusters. Try: kubectl config get-contexts") };
  }

  if (cmd === "create" && (pos[1] === "namespace" || pos[1] === "ns")) {
    const name = pos[2];
    if (!name) return { lines: err("error: namespace name required") };
    if (dryRunMode(flags) !== "client" && findObject(shell.world, ctx, "Namespace", undefined, name)) {
      return { lines: err(`Error from server (AlreadyExists): namespaces "${name}" already exists`) };
    }
    const obj: KubeObject = { apiVersion: "v1", kind: "Namespace", metadata: { name } };
    store(shell, ctx, obj);
    return { lines: changed(flags, obj, `namespace/${name} created`) };
  }

  if (cmd === "create" && pos[1] === "secret" && pos[2] === "tls") {
    const name = pos[3];
    const cert = typeof flags.cert === "string" ? flags.cert : "";
    const key = typeof flags.key === "string" ? flags.key : "";
    if (!name || !cert || !key) return { lines: err("error: usage: kubectl create secret tls NAME --cert=FILE --key=FILE") };
    const crt = readFile(shell, cert);
    const pem = readFile(shell, key);
    if (crt === undefined) return { lines: err(`error: open ${cert}: no such file`) };
    if (pem === undefined) return { lines: err(`error: open ${key}: no such file`) };
    const namespace = nsOf(flags);
    if (dryRunMode(flags) !== "client" && findObject(shell.world, ctx, "Secret", namespace, name)) {
      return { lines: err(`Error from server (AlreadyExists): secrets "${name}" already exists`) };
    }
    const obj = syncSecret({
      apiVersion: "v1",
      kind: "Secret",
      type: "kubernetes.io/tls",
      metadata: { name, namespace },
      stringData: { "tls.crt": crt, "tls.key": pem },
    });
    store(shell, ctx, obj);
    return { lines: changed(flags, obj, `secret/${name} created`) };
  }

  const kindToken = pos[1] ?? "";
  const kinds = kindToken.split(",").filter(Boolean).map(canonicalKind);

  if (cmd === "get" || cmd === "describe") {
    if (kinds.length === 0) return { lines: err("error: you must specify the type of resource") };
    const all = flags["all-namespaces"] === true || flags.A === true;
    const namespace = typeof flags.namespace === "string" ? flags.namespace : all ? undefined : "default";
    const name = pos[2];
    const blocks: string[] = [];
    for (const kind of kinds) {
      let items = listObjects(shell.world, ctx, kind, all ? undefined : namespace, all || !NAMESPACED.has(kind));
      if (!all && NAMESPACED.has(kind)) {
        items = items.filter((i) => (i.metadata.namespace ?? "") === (namespace ?? "default"));
      }
      if (name) items = items.filter((i) => i.metadata.name === name);
      const selector = typeof flags.selector === "string" ? flags.selector : "";
      if (selector) items = items.filter((i) => selectorMatch(selector, i.metadata.labels));
      if (name && items.length === 0) {
        return { lines: err(`Error from server (NotFound): ${kind.toLowerCase()}s "${name}" not found`) };
      }
      if (cmd === "describe") {
        if (items.length === 0) blocks.push(`No resources found in ${namespace ?? "cluster"} namespace.`);
        else blocks.push(items.map((item) => describeObject(item, shell.world.clusters[ctx].objects)).join("\n\n"));
      } else if (items.length === 0) {
        blocks.push(name ? "" : `No resources found in ${all ? "any" : (namespace ?? "cluster")} namespace.`);
      } else {
        blocks.push(renderGet(items, flags.output, kind));
      }
    }
    return { lines: out(blocks.filter(Boolean).join("\n")) };
  }

  if (cmd === "apply" || cmd === "create" || cmd === "replace" || cmd === "delete") {
    const file = typeof flags.filename === "string" ? flags.filename : "";
    if ((cmd === "apply" || cmd === "replace" || (cmd === "create" && file) || (cmd === "delete" && file)) && file) {
      const text = file === "-" ? stdin ?? "" : readFile(shell, file);
      if (text === undefined) return { lines: err(`error: the path "${file}" does not exist`) };
      if (!text.trim()) return { lines: err("error: no objects passed to apply") };
      try {
        const objects = parseManifest(text);
        if (cmd === "delete") {
          const lines: OutLine[] = [];
          for (const obj of objects) {
            const namespace = obj.metadata.namespace ?? (NAMESPACED.has(obj.kind) ? nsOf(flags) : undefined);
            const cluster = shell.world.clusters[ctx];
            const before = cluster.objects.length;
            cluster.objects = cluster.objects.filter(
              (o) =>
                !(
                  o.kind === obj.kind &&
                  o.metadata.name === obj.metadata.name &&
                  (namespace === undefined || (o.metadata.namespace ?? "") === namespace)
                ),
            );
            const label = `${obj.kind.toLowerCase()}/${obj.metadata.name}`;
            if (cluster.objects.length === before) lines.push(...out(`${label} not found`));
            else lines.push(...deleted(flags, label, `${label} deleted`));
          }
          return { lines };
        }
        return { lines: submitObjects(shell, ctx, cmd, objects, flags) };
      } catch (e) {
        return { lines: err(`error: ${e instanceof Error ? e.message : "could not parse manifest"}`) };
      }
    }
  }

  if (cmd === "delete") {
    const kind = kinds[0];
    const name = pos[2];
    if (!kind || !name) return { lines: err("error: resource and name required") };
    const namespace = NAMESPACED.has(kind) ? nsOf(flags) : undefined;
    const cluster = shell.world.clusters[ctx];
    const before = cluster.objects.length;
    cluster.objects = cluster.objects.filter(
      (o) =>
        !(
          o.kind === kind &&
          o.metadata.name === name &&
          (namespace === undefined || (o.metadata.namespace ?? "") === namespace)
        ),
    );
    if (cluster.objects.length === before) return { lines: err(`Error from server (NotFound): ${kind.toLowerCase()}s "${name}" not found`) };
    return { lines: deleted(flags, `${kind.toLowerCase()}/${name}`, `${kind.toLowerCase()} "${name}" deleted`) };
  }

  if (cmd === "patch") {
    const kind = kinds[0];
    const name = pos[2];
    const raw = typeof flags.patch === "string" ? flags.patch : stdin ?? "";
    if (!kind || !name || !raw) {
      return { lines: err("error: usage: kubectl patch <kind> <name> [--type=strategic|merge|json] -p '{json}'") };
    }
    const type = (flags.type ?? "strategic") as PatchType;
    if (!PATCH_TYPES.includes(type)) {
      return { lines: err(`error: --type must be one of [${PATCH_TYPES.join(" ")}], not "${type}"`) };
    }
    const namespace = NAMESPACED.has(kind) ? nsOf(flags) : undefined;
    const obj = findObject(shell.world, ctx, kind, namespace, name);
    if (!obj) return { lines: err(`Error from server (NotFound): ${kind.toLowerCase()}s "${name}" not found`) };
    if (type === "strategic" && !supportsStrategic(obj.apiVersion)) {
      return {
        lines: err(
          `error: application/strategic-merge-patch+json is not supported by ${obj.apiVersion}, Kind=${kind}: the body of the request was in an unknown format - accepted media types include: application/json-patch+json, application/merge-patch+json, application/apply-patch+yaml`,
        ),
      };
    }
    let patch: unknown;
    try {
      patch = JSON.parse(raw);
    } catch {
      return { lines: err("error: patch must be JSON") };
    }
    try {
      const patchObject = { json: jsonPatch, merge: mergePatch, strategic: strategicPatch }[type];
      const next = syncSecret(patchObject(printable(obj), patch));
      if (dryRunMode(flags) !== "client") validatePatched(obj, next);
      store(shell, ctx, next, obj);
      return { lines: changed(flags, next, `${kind.toLowerCase()}/${name} patched`) };
    } catch (e) {
      if (e instanceof PatchError) return { lines: err(e.message) };
      throw e;
    }
  }

  if (cmd === "label" || cmd === "annotate") {
    const kind = kinds[0];
    const name = pos[2];
    const pairs = pos.slice(3).filter((p) => p.includes("=") || p.endsWith("-"));
    if (!kind || !name || pairs.length === 0) {
      return { lines: err(`error: usage: kubectl ${cmd} <kind> <name> key=value`) };
    }
    const namespace = NAMESPACED.has(kind) ? nsOf(flags) : undefined;
    const obj = findObject(shell.world, ctx, kind, namespace, name);
    if (!obj) return { lines: err(`Error from server (NotFound): ${kind.toLowerCase()}s "${name}" not found`) };
    const bag = cmd === "label" ? (obj.metadata.labels ??= {}) : (obj.metadata.annotations ??= {});
    for (const pair of pairs) {
      if (pair.endsWith("-")) {
        delete bag[pair.slice(0, -1)];
        continue;
      }
      const eq = pair.indexOf("=");
      const key = pair.slice(0, eq);
      const value = pair.slice(eq + 1);
      if (bag[key] !== undefined && flags.overwrite !== true) {
        return { lines: err(`error: '${key}' already has a value, and --overwrite is false`) };
      }
      bag[key] = value;
    }
    return { lines: changed(flags, obj, `${kind.toLowerCase()}/${name} ${cmd === "label" ? "labeled" : "annotated"}`) };
  }

  if (cmd === "edit") {
    const kind = kinds[0];
    const name = pos[2];
    if (!kind || !name) return { lines: err("error: usage: kubectl edit <kind> <name>") };
    const namespace = NAMESPACED.has(kind) ? nsOf(flags) : undefined;
    const obj = findObject(shell.world, ctx, kind, namespace, name);
    if (!obj) return { lines: err(`Error from server (NotFound): ${kind.toLowerCase()}s "${name}" not found`) };
    return {
      lines: [],
      edit: {
        title: `edit ${kind.toLowerCase()}/${name}`,
        content: yamlDump(printable(obj)),
        mode: "apply",
        target: { context: ctx, kind, namespace, name },
      },
    };
  }

  return { lines: err(`error: unknown command "${cmd}". This lab supports get, describe, apply, delete, patch, label, annotate, edit, create, config.`) };
}

function runArgv(
  shell: Shell,
  argvIn: string[],
  io: { stdin: string | null; redirect: { path: string; append: boolean } | null },
): ExecResult {
  const argv = expandAlias(shell, argvIn);
  const cmd = argv[0];
  if (!cmd) return { shell, lines: [] };

  if (cmd === "alias") {
    const spec = argv.slice(1).join(" ");
    const eq = spec.indexOf("=");
    if (eq === -1) return { shell, lines: out(Object.entries(shell.aliases).map(([k, v]) => `alias ${k}='${v}'`).join("\n")) };
    shell.aliases[spec.slice(0, eq)] = spec.slice(eq + 1).replace(/^['"]|['"]$/g, "");
    return { shell, lines: [] };
  }

  if (cmd === "cd") {
    const dest = argv[1] ?? "/home/candidate";
    const path = resolvePath(shell.world.cwd, dest);
    const hasChild = Object.keys(shell.world.files).some((f) => f === path || f.startsWith(`${path}/`));
    const known = path === "/" || path === "/home" || path === "/home/candidate" || path === "/opt" || path === "/opt/course" || path === "/tmp" || hasChild;
    if (!known) return { shell, lines: err(`bash: cd: ${dest}: No such file or directory`) };
    shell.world.cwd = path;
    return { shell, lines: [] };
  }

  if (cmd === "pwd") return { shell, lines: out(shell.world.cwd) };

  if (cmd === "ls") {
    const target = argv.filter((a) => !a.startsWith("-")).slice(1)[0];
    const path = resolvePath(shell.world.cwd, target ?? ".");
    const file = shell.world.files[path];
    if (file !== undefined) return finish(shell, out(baseName(path)), io.redirect);
    const names = listDir(shell, path);
    if (names.length === 0 && path !== shell.world.cwd && !["/tmp", "/home", "/home/candidate", "/opt", "/opt/course", "/"].includes(path)) {
      return { shell, lines: err(`ls: cannot access '${target ?? path}': No such file or directory`) };
    }
    return finish(shell, out(names.join("  ")), io.redirect);
  }

  if (cmd === "cat" || cmd === "head" || cmd === "tail") {
    const files = argv.slice(1).filter((a) => !a.startsWith("-"));
    if (files.length === 0) {
      return finish(shell, out(io.stdin ?? ""), io.redirect);
    }
    const chunks: string[] = [];
    for (const file of files) {
      const text = readFile(shell, file);
      if (text === undefined) return { shell, lines: err(`${cmd}: ${file}: No such file or directory`) };
      if (cmd === "head") chunks.push(text.split("\n").slice(0, 20).join("\n"));
      else if (cmd === "tail") chunks.push(text.split("\n").slice(-20).join("\n"));
      else chunks.push(text.replace(/\n$/, ""));
    }
    return finish(shell, out(chunks.join("\n")), io.redirect);
  }

  if (cmd === "echo") {
    return finish(shell, out(argv.slice(1).join(" ")), io.redirect);
  }

  if (cmd === "mkdir") {
    return { shell, lines: [] };
  }

  if (cmd === "rm") {
    for (const file of argv.slice(1).filter((a) => !a.startsWith("-"))) {
      delete shell.world.files[resolvePath(shell.world.cwd, file)];
    }
    return { shell, lines: [] };
  }

  if (cmd === "cp") {
    const src = argv[1];
    const dst = argv[2];
    if (!src || !dst) return { shell, lines: err("cp: missing operand") };
    const text = readFile(shell, src);
    if (text === undefined) return { shell, lines: err(`cp: cannot stat '${src}': No such file`) };
    writeFile(shell, dst, text);
    return { shell, lines: [] };
  }

  if (cmd === "grep") {
    const args = argv.slice(1).filter((a) => a !== "-n" && a !== "-i" && a !== "--");
    const insensitive = argv.includes("-i");
    const pattern = args[0];
    const file = args[1];
    if (!pattern || !file) return { shell, lines: err("grep: usage: grep [-i] PATTERN FILE") };
    const text = readFile(shell, file);
    if (text === undefined) return { shell, lines: err(`grep: ${file}: No such file`) };
    const lines = text.split("\n").filter((line) => {
      const hay = insensitive ? line.toLowerCase() : line;
      const needle = insensitive ? pattern.toLowerCase() : pattern;
      return hay.includes(needle);
    });
    return { shell, lines: lines.length ? out(lines.join("\n")) : err("") };
  }

  if (cmd === "clear") return { shell, lines: [], clear: true };

  if (cmd === "history" || cmd === "export" || cmd === "set" || cmd === "source" || cmd === "true") {
    return { shell, lines: [] };
  }

  if (cmd === "help") {
    return {
      shell,
      lines: out(
        `Workstation commands: ls, cd, pwd, cat, head, grep, clear
kubectl (alias k): config, get, describe, apply -f, delete, patch, label, annotate, edit, create
Manifests: cat > /tmp/x.yaml <<'EOF' ... EOF
Contexts: kubectl config use-context cluster1|cluster2
Reference material is in the Docs tab. Task files are under /opt/course/.`,
      ),
    };
  }

  if (cmd === "ip") {
    return {
      shell,
      lines: out(readFile(shell, "/opt/course/3/ip-route.txt") ?? ""),
    };
  }

  if (cmd === "tcpdump") {
    return { shell, lines: out(readFile(shell, "/opt/course/3/tcpdump.txt") ?? "") };
  }

  if (cmd === "dig" || cmd === "nslookup") {
    return { shell, lines: out(resolveName(shell, argv[1] ?? "")) };
  }

  if (cmd === "vi" || cmd === "vim" || cmd === "nano") {
    const file = argv[1];
    if (!file) return { shell, lines: err(`${cmd}: no file`) };
    const path = resolvePath(shell.world.cwd, file);
    return {
      shell,
      lines: [],
      edit: { title: `${cmd} ${path}`, content: shell.world.files[path] ?? "", mode: "file", path },
    };
  }

  if (cmd === "kubectl") {
    const result = kubectl(shell, argv, io.stdin);
    if (io.redirect && result.lines.some((l) => l.stream === "out")) {
      writeFile(
        shell,
        io.redirect.path,
        result.lines
          .filter((l) => l.stream === "out")
          .map((l) => l.text)
          .join("\n") + "\n",
        io.redirect.append,
      );
      return { shell, lines: result.lines.filter((l) => l.stream === "err"), edit: result.edit };
    }
    return { shell, lines: result.lines, edit: result.edit };
  }

  return { shell, lines: err(`bash: ${cmd}: command not found`) };
}

function finish(
  shell: Shell,
  lines: OutLine[],
  redirect: { path: string; append: boolean } | null,
): ExecResult {
  if (!redirect) return { shell, lines };
  const text = lines.filter((l) => l.stream === "out").map((l) => l.text).join("\n");
  writeFile(shell, redirect.path, text.length ? `${text}\n` : "", redirect.append);
  return { shell, lines: lines.filter((l) => l.stream === "err") };
}

function resolveName(shell: Shell, name: string): string {
  if (!name) return "usage: dig <service.namespace.svc.cluster.local>";
  const services = shell.world.clusters[shell.world.current].objects.filter((o) => o.kind === "Service");
  const hit = services.find((s) => {
    const fq = `${s.metadata.name}.${s.metadata.namespace}.svc.cluster.local`;
    return name === fq || name === `${s.metadata.name}.${s.metadata.namespace}` || name === s.metadata.name;
  });
  if (!hit) return `;; NXDOMAIN\n; ${name} not found in ${shell.world.current}`;
  const spec = hit.spec as { clusterIP?: string; ports?: { port?: number }[] };
  const fq = `${hit.metadata.name}.${hit.metadata.namespace}.svc.cluster.local`;
  if (spec?.clusterIP === "None") {
    return `;; ANSWER SECTION:\n${fq}. 30 IN CNAME headless\n; no cluster IP — use an EndpointSlice`;
  }
  return `;; ANSWER SECTION:\n${fq}. 30 IN A ${spec?.clusterIP ?? "?"}\n;; ports ${spec?.ports?.map((p) => p.port).join(",") ?? ""}`;
}

export function execLine(shell: Shell, line: string): ExecResult {
  const next = cloneShell(shell);
  if (next.heredoc) {
    if (line.trim() === next.heredoc.delim) {
      const body = `${next.heredoc.lines.join("\n")}${next.heredoc.lines.length ? "\n" : ""}`;
      const pending = next.heredoc;
      next.heredoc = null;
      if (pending.redirect && !pending.stdin) {
        writeFile(next, pending.redirect.path, body, pending.redirect.append);
        if (pending.argv.length === 0 || pending.argv[0] === "cat") return { shell: next, lines: [] };
      }
      return runArgv(next, pending.argv, {
        stdin: pending.stdin ? body : null,
        redirect: pending.stdin ? pending.redirect : null,
      });
    }
    next.heredoc.lines.push(line);
    return { shell: next, lines: [] };
  }

  const trimmed = line.trim();
  if (!trimmed) return { shell: next, lines: [] };
  if (trimmed.startsWith("#")) return { shell: next, lines: [] };

  const heredoc = line.match(/^(.*?)<<-?\s*(['"]?)([A-Za-z0-9_]+)\2\s*$/);
  if (heredoc) {
    const extracted = extractRedirect(tokenize(heredoc[1].trim()));
    next.heredoc = {
      delim: heredoc[3],
      lines: [],
      argv: extracted.argv,
      redirect: extracted.redirect,
      stdin: wantsStdin(extracted.argv),
    };
    return { shell: next, lines: [] };
  }

  const extracted = extractRedirect(tokenize(trimmed));
  return runArgv(next, extracted.argv, { stdin: null, redirect: extracted.redirect });
}

export function execScript(shell: Shell, script: string): Shell {
  let current = shell;
  for (const line of script.replace(/\r\n/g, "\n").split("\n")) {
    const result = execLine(current, line);
    current = result.shell;
  }
  return current;
}

export function interrupt(shell: Shell): Shell {
  const next = cloneShell(shell);
  next.heredoc = null;
  return next;
}

export function promptFor(shell: Shell): string {
  if (shell.heredoc) return "> ";
  const cwd = shell.world.cwd === "/home/candidate" ? "~" : shell.world.cwd;
  return `candidate@workstation:${cwd}$ `;
}

export function applyManifestText(shell: Shell, text: string): ExecResult {
  const next = cloneShell(shell);
  return runArgv(next, ["kubectl", "apply", "-f", "-"], { stdin: text.endsWith("\n") ? text : `${text}\n`, redirect: null });
}

export function writeEditedFile(shell: Shell, path: string, content: string): Shell {
  const next = cloneShell(shell);
  next.world.files[path] = content.endsWith("\n") ? content : `${content}\n`;
  return next;
}

/**
 * Save what `kubectl edit` opened. A rejected edit changes nothing and comes back as a new edit
 * request, with the error as comments above the text, the way kubectl reopens the editor.
 */
export function saveEdit(shell: Shell, target: EditTarget, title: string, text: string): ExecResult {
  const { context, kind, namespace, name } = target;
  const live = findObject(shell.world, context, kind, namespace, name);
  if (!live) return { shell, lines: err(`Error from server (NotFound): ${pluralOf(kind)} "${name}" not found`) };
  const body = text.replace(/^(#.*(\n|$))+/, "");
  const reopen = (message: string): ExecResult => ({
    shell,
    lines: err(message),
    edit: { title, content: `${message.replace(/^/gm, "# ")}\n#\n${body}`, mode: "apply", target },
  });
  try {
    const objects = parseManifest(body);
    if (objects.length === 0) return { shell, lines: err("Edit cancelled, saved file was empty.") };
    if (objects.length > 1) return reopen("error: the edited file must hold exactly one object");
    if (sameJson(objects[0], printable(live))) return { shell, lines: out("Edit cancelled, no changes made.") };
    const edited = syncSecret(objects[0]);
    validatePatched(live, edited);
    const next = cloneShell(shell);
    store(next, context, edited, findObject(next.world, context, kind, namespace, name));
    return { shell: next, lines: out(`${kind.toLowerCase()}/${name} edited`) };
  } catch (e) {
    const message = e instanceof Error ? e.message : "could not parse manifest";
    return reopen(e instanceof PatchError ? message : `error: ${message}`);
  }
}
