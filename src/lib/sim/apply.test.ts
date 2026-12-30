import assert from "node:assert/strict";
import test from "node:test";
import { questions } from "../exam/questions.ts";
import { applyManifestText, execLine, execScript, saveEdit } from "./engine.ts";
import { type KubeObject, type Shell, asRecord, findObject } from "./model.ts";
import { LAST_APPLIED } from "./patch.ts";
import { createShell } from "./seed.ts";

const NO_IMAGE =
  'The Deployment "checkout" is invalid: spec.template.spec.containers[0].image: Required value';

const deployment = (name: string, spec: unknown) => ({
  apiVersion: "apps/v1",
  kind: "Deployment",
  metadata: { name, namespace: "pay" },
  spec,
});
const withContainers = (...containers: unknown[]) => ({ template: { spec: { containers } } });

function apply(shell: Shell, ...manifests: unknown[]) {
  const result = applyManifestText(shell, manifests.map((m) => JSON.stringify(m)).join("\n---\n"));
  return {
    shell: result.shell,
    out: result.lines.filter((l) => l.stream === "out").map((l) => l.text),
    err: result.lines.filter((l) => l.stream === "err").map((l) => l.text),
  };
}

function find(shell: Shell, kind: string, ns: string | undefined, name: string, ctx = "cluster1"): KubeObject {
  const obj = findObject(shell.world, ctx, kind, ns, name);
  assert.ok(obj, `${kind} ${name}`);
  return obj;
}

function container(shell: Shell, name = "checkout") {
  const template = asRecord(find(shell, "Deployment", "pay", name).spec?.template);
  return (asRecord(template.spec).containers as Record<string, unknown>[])[0];
}

function openEdit(shell: Shell, command: string) {
  const { edit } = execLine(shell, command);
  assert.ok(edit?.mode === "apply");
  return { ...edit, save: (text: string) => saveEdit(shell, edit.target, edit.title, text) };
}

test("apply rejects an object without an image and changes nothing", () => {
  const before = createShell();
  const created = apply(before, deployment("fresh", withContainers({ name: "app" })));
  assert.deepEqual(created.err, [NO_IMAGE.replace("checkout", "fresh")]);
  assert.deepEqual(created.shell.world, before.world);

  const added = apply(before, deployment("checkout", withContainers({ name: "sidecar" })));
  assert.equal(added.err.at(-1), NO_IMAGE);
  assert.deepEqual(added.shell.world, before.world);
});

test("a rejected object does not stop the others in the file", () => {
  const { shell, out, err } = apply(
    createShell(),
    deployment("bad", withContainers({ name: "app" })),
    { apiVersion: "v1", kind: "Namespace", metadata: { name: "demo" } },
  );
  assert.deepEqual(out, ["namespace/demo created"]);
  assert.equal(err.length, 1);
  assert.equal(findObject(shell.world, "cluster1", "Deployment", "pay", "bad"), undefined);
});

test("a partial manifest keeps the live fields it does not name", () => {
  const env = [{ name: "A", value: "1" }];
  const { shell, err } = apply(createShell(), deployment("checkout", withContainers({ name: "app", env })));
  assert.match(err[0], /^Warning: resource deployments\/checkout is missing the kubectl/);
  assert.equal(container(shell).image, "checkout:1");
  assert.deepEqual(container(shell).env, env);
  assert.equal(find(shell, "Deployment", "pay", "checkout").spec?.replicas, 1);
});

test("apply removes what the last apply set, and nothing else", () => {
  const full = {
    name: "app",
    image: "web:1",
    command: ["run"],
    env: [
      { name: "A", value: "1" },
      { name: "B", value: "2" },
    ],
  };
  let { shell } = apply(createShell(), deployment("web", withContainers(full)));
  shell = execLine(
    shell,
    `kubectl -n pay patch deploy web -p '{"spec":{"replicas":3,"template":{"spec":{"containers":[{"name":"app","env":[{"name":"C","value":"3"}]}]}}}}'`,
  ).shell;
  const next = { name: "app", image: "web:2", env: [{ name: "A", value: "1" }] };
  const result = apply(shell, deployment("web", withContainers(next)));
  assert.deepEqual(result.err, []);
  assert.deepEqual(container(result.shell, "web"), {
    name: "app",
    image: "web:2",
    env: [
      { name: "C", value: "3" },
      { name: "A", value: "1" },
    ],
  });
  assert.equal(find(result.shell, "Deployment", "pay", "web").spec?.replicas, 3);
});

test("custom resources replace lists", () => {
  const gateway = (...listeners: string[]) => ({
    apiVersion: "gateway.networking.k8s.io/v1",
    kind: "Gateway",
    metadata: { name: "g" },
    spec: { listeners: listeners.map((name) => ({ name })) },
  });
  const first = apply(createShell(), gateway("a", "b"));
  const second = apply(first.shell, gateway("c"));
  assert.deepEqual(find(second.shell, "Gateway", "default", "g").spec, { listeners: [{ name: "c" }] });
});

test("applying the official manifests twice reports unchanged", () => {
  for (const id of ["endpointslice", "gateway", "netpol", "catalog-svc"]) {
    const solution = questions.find((q) => q.id === id)?.solution ?? "";
    const manifest = /<<'EOF'\n([\s\S]*?)\nEOF/.exec(solution)?.[1] ?? "";
    const first = applyManifestText(createShell(), manifest);
    const second = applyManifestText(first.shell, manifest);
    assert.ok(second.lines.length > 0);
    for (const line of second.lines) assert.match(line.text, / unchanged$/);
    assert.deepEqual(second.shell.world, first.shell.world);
  }
});

test("the last-applied annotation has kubectl's format", () => {
  const { shell } = apply(createShell(), { kind: "Pod", apiVersion: "v1", metadata: { name: "p" }, spec: { containers: [{ name: "a", image: "b" }] } });
  assert.equal(
    find(shell, "Pod", "default", "p").metadata.annotations?.[LAST_APPLIED],
    '{"apiVersion":"v1","kind":"Pod","metadata":{"annotations":{},"name":"p","namespace":"default"},"spec":{"containers":[{"image":"b","name":"a"}]}}\n',
  );
});

test("create refuses an existing object, replace a missing one", () => {
  const files = (name: string) =>
    execScript(createShell(), `cat > /tmp/x.yaml <<EOF\n${JSON.stringify(deployment(name, withContainers({ name: "app", image: "new:1" })))}\nEOF`);
  const exists = execLine(files("checkout"), "kubectl create -f /tmp/x.yaml");
  assert.equal(
    exists.lines[0].text,
    'Error from server (AlreadyExists): error when creating "/tmp/x.yaml": deployments.apps "checkout" already exists',
  );
  const missing = execLine(files("zzz"), "kubectl replace -f /tmp/x.yaml");
  assert.equal(
    missing.lines[0].text,
    'Error from server (NotFound): error when replacing "/tmp/x.yaml": deployments.apps "zzz" not found',
  );
  const replaced = execLine(files("checkout"), "kubectl replace -f /tmp/x.yaml");
  assert.deepEqual(container(replaced.shell), { name: "app", image: "new:1" });
  assert.match(execLine(createShell(), "kubectl create ns pay").lines[0].text, /AlreadyExists/);
});

test("a dry run never changes a stored object", () => {
  const shell = execScript(
    createShell(),
    `cat > /tmp/new.yaml <<EOF\n${JSON.stringify(deployment("fresh", withContainers({ name: "app", image: "a:1" })))}\nEOF
cat > /tmp/live.yaml <<EOF\n${JSON.stringify(deployment("checkout", { replicas: 5, ...withContainers({ name: "app", image: "a:1" }) }))}\nEOF`,
  );
  const commands = [
    "apply -f /tmp/new.yaml",
    "apply -f /tmp/live.yaml",
    "create -f /tmp/new.yaml",
    "create ns demo",
    "-n edge create secret tls t --cert=/opt/course/18/tls.crt --key=/opt/course/18/tls.key",
    "replace -f /tmp/live.yaml",
    "delete -f /tmp/live.yaml",
    "-n pay delete deploy checkout",
    `-n pay patch deploy checkout -p '{"spec":{"replicas":5}}'`,
    "-n pay label deploy checkout a=b",
    "-n pay annotate deploy checkout a=b",
  ];
  for (const command of commands) {
    for (const [flag, suffix] of [
      ["--dry-run", " (dry run)"],
      ["--dry-run=client", " (dry run)"],
      ["--dry-run=server", " (server dry run)"],
    ]) {
      const result = execLine(shell, `kubectl ${flag} ${command}`);
      const last = result.lines.at(-1);
      assert.ok(last?.stream === "out" && last.text.endsWith(suffix), `${flag} ${command}: ${last?.text}`);
      assert.deepEqual(result.shell.world, shell.world, `${flag} ${command}`);
    }
    assert.notDeepEqual(execLine(shell, `kubectl ${command} --dry-run=none`).shell.world, shell.world);
  }
});

test("only a server dry run validates", () => {
  const drop = `kubectl -n pay patch deploy checkout --type=json -p '[{"op":"remove","path":"/spec/template/spec/containers/0/image"}]'`;
  assert.equal(execLine(createShell(), `${drop} --dry-run=server`).lines[0].text, NO_IMAGE);
  assert.equal(execLine(createShell(), `${drop} --dry-run=client`).lines[0].text, "deployment/checkout patched (dry run)");
});

test("unusable --dry-run flags are refused", () => {
  const text = (command: string) => execLine(createShell(), command).lines[0].text;
  assert.equal(
    text("kubectl create ns x --dry-run=foo"),
    'error: Invalid dry-run value (foo). Must be "none", "server", or "client".',
  );
  assert.equal(text("kubectl -n pay edit deploy checkout --dry-run=server"), "error: unknown flag: --dry-run");
});

test("--dry-run=client -o yaml writes a manifest that can be applied", () => {
  const shell = execScript(
    createShell(),
    `kubectl -n edge create secret tls shop-tls --cert=/opt/course/18/tls.crt --key=/opt/course/18/tls.key --dry-run=client -o yaml > /tmp/s.yaml`,
  );
  assert.doesNotMatch(shell.world.files["/tmp/s.yaml"], /stringData|dry run/);
  const applied = execLine(shell, "kubectl apply -f /tmp/s.yaml").shell;
  const secret = find(applied, "Secret", "edge", "shop-tls");
  assert.equal(secret.stringData?.["tls.crt"], shell.world.files["/opt/course/18/tls.crt"]);
});

test("patching a Secret keeps data and stringData in step", () => {
  const script = `kubectl create secret tls t --cert=/opt/course/18/tls.crt --key=/opt/course/18/tls.key
kubectl patch secret t -p '{"data":{"tls.crt":"bmV3"},"stringData":{"note":"hi"}}'`;
  const secret = find(execScript(createShell(), script), "Secret", "default", "t");
  assert.equal(secret.stringData?.["tls.crt"], "new");
  assert.equal(secret.data?.note, "aGk=");
});

test("a rejected edit changes nothing and reopens with the error", () => {
  const shell = createShell();
  const edit = openEdit(shell, "kubectl -n pay edit deploy checkout");
  const broken = edit.content.replace(/ +image: checkout:1\n/, "");
  assert.notEqual(broken, edit.content);
  const result = edit.save(broken);
  assert.deepEqual(result.lines, [{ stream: "err", text: NO_IMAGE }]);
  assert.deepEqual(result.shell.world, shell.world);
  assert.equal(result.edit?.content, `# ${NO_IMAGE}\n#\n${broken}`);
  // A second failure replaces the comments instead of stacking them.
  assert.equal(edit.save(result.edit?.content ?? "").edit?.content, result.edit?.content);
  assert.match(edit.save("a: [").lines[0].text, /^error: /);
});

test("edit replaces the whole object, in the context it was opened from", () => {
  const edit = openEdit(createShell(), "kubectl --context cluster2 -n kube-system edit cm cilium-config");
  const { shell, lines } = edit.save(edit.content.replace(/ +enable-wireguard: .*\n/, "").replace("cluster-id: '0'", "cluster-id: '7'"));
  assert.equal(lines[0].text, "configmap/cilium-config edited");
  const data = find(shell, "ConfigMap", "kube-system", "cilium-config", "cluster2").data ?? {};
  assert.equal(data["cluster-id"], "7");
  assert.ok(!("enable-wireguard" in data));
  assert.equal(find(shell, "ConfigMap", "kube-system", "cilium-config").data?.["cluster-id"], "0");

  const labels = openEdit(createShell(), "kubectl edit no node1");
  const unlabeled = labels.save(labels.content.replace(/ +role: worker\n/, "")).shell;
  assert.equal(find(unlabeled, "Node", undefined, "node1").metadata.labels?.role, undefined);
});

test("saving an edit without changes is cancelled", () => {
  const edit = openEdit(createShell(), "kubectl -n shop edit svc inventory");
  assert.equal(edit.save(edit.content).lines[0].text, "Edit cancelled, no changes made.");
  assert.equal(edit.save("").lines[0].text, "Edit cancelled, saved file was empty.");
});

test("built-in kinds have short and lowercase names, and are validated", () => {
  const job = (image?: string) => ({
    apiVersion: "batch/v1",
    kind: "CronJob",
    metadata: { name: "backup" },
    spec: { jobTemplate: { spec: withContainers({ name: "app", image }) } },
  });
  const { shell } = apply(createShell(), job("backup:1"));
  for (const kind of ["cj", "cronjob", "cronjobs", "CronJob"]) {
    const result = execLine(shell, `kubectl patch ${kind} backup -p '{"spec":{"suspend":true}}'`);
    assert.equal(result.lines[0].text, "cronjob/backup patched");
  }
  assert.deepEqual(apply(createShell(), job()).err, [
    'The CronJob "backup" is invalid: spec.jobTemplate.spec.template.spec.containers[0].image: Required value',
  ]);
});
