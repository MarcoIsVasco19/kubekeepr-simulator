import assert from "node:assert/strict";
import test from "node:test";
import { applyManifestText, execLine } from "./engine.ts";
import { type KubeObject, type Shell, asRecord, findObject } from "./model.ts";
import { supportsStrategic } from "./patch.ts";
import { createShell } from "./seed.ts";

const CHECKOUT = "-n pay patch deploy checkout";
const RECOMMENDATIONS = "-n shop patch svc recommendations";
const ADD_ENV = {
  spec: { template: { spec: { containers: [{ name: "app", env: [{ name: "A", value: "1" }] }] } } },
};
const REJECTED =
  "The request is invalid: the server rejected our request due to an error in our request";

function run(shell: Shell, target: string, type: string, patch: unknown) {
  const result = execLine(shell, `kubectl ${target} ${type} -p '${JSON.stringify(patch)}'`);
  assert.equal(result.lines.length, 1);
  return { shell: result.shell, ...result.lines[0] };
}

function patched(target: string, type: string, patch: unknown, shell = createShell()): Shell {
  const result = run(shell, target, type, patch);
  assert.equal(result.stream, "out", result.text);
  return result.shell;
}

function rejected(target: string, type: string, patch: unknown, message: string) {
  const before = createShell();
  const result = run(before, target, type, patch);
  assert.deepEqual([result.stream, result.text], ["err", message]);
  assert.deepEqual(result.shell.world, before.world, "a rejected patch must change nothing");
}

function find(shell: Shell, kind: string, ns: string | undefined, name: string): KubeObject {
  const obj = findObject(shell.world, "cluster1", kind, ns, name);
  assert.ok(obj);
  return obj;
}

const podSpec = (shell: Shell) =>
  asRecord(asRecord(find(shell, "Deployment", "pay", "checkout").spec?.template).spec) as {
    containers: Record<string, unknown>[];
    tolerations?: unknown;
  };
const svcSpec = (shell: Shell) => find(shell, "Service", "shop", "recommendations").spec ?? {};
const inPod = (spec: unknown) => ({ spec: { template: { spec } } });

test("merge replaces the containers list, so losing image is rejected", () => {
  rejected(
    CHECKOUT,
    "--type=merge",
    ADD_ENV,
    'The Deployment "checkout" is invalid: spec.template.spec.containers[0].image: Required value',
  );
});

test("several validation errors are listed like kubectl lists them", () => {
  rejected(
    CHECKOUT,
    "--type=merge",
    inPod({ containers: [{ env: [] }] }),
    'The Deployment "checkout" is invalid: \n* spec.template.spec.containers[0].name: Required value\n* spec.template.spec.containers[0].image: Required value',
  );
  for (const containers of [[], null]) {
    rejected(
      CHECKOUT,
      "--type=merge",
      inPod({ containers }),
      'The Deployment "checkout" is invalid: spec.template.spec.containers: Required value',
    );
  }
});

test("merge accepts a complete list and drops fields it does not name", () => {
  const shell = patched(
    CHECKOUT,
    "--type=merge",
    inPod({ containers: [{ name: "web", image: "web:2" }] }),
  );
  assert.deepEqual(podSpec(shell).containers, [{ name: "web", image: "web:2" }]);
});

test("strategic is the default and merges containers by name", () => {
  for (const type of ["", "--type=strategic", "--type strategic"]) {
    const [container] = podSpec(patched(CHECKOUT, type, ADD_ENV)).containers;
    assert.equal(container.image, "checkout:1");
    assert.deepEqual(container.ports, [{ containerPort: 8080 }]);
    assert.deepEqual(container.env, [{ name: "A", value: "1" }]);
  }
});

test("strategic replaces lists that have no merge key", () => {
  const first = patched(CHECKOUT, "", inPod({ tolerations: [{ key: "a" }] }));
  const second = patched(CHECKOUT, "", inPod({ tolerations: [{ key: "b" }] }), first);
  assert.deepEqual(podSpec(second).tolerations, [{ key: "b" }]);
});

test("strategic rejects items without a merge key, new invalid containers, and directives", () => {
  rejected(
    CHECKOUT,
    "",
    inPod({ containers: [{ env: [] }] }),
    "Error from server: map: map[env:[]] does not contain declared merge key: name",
  );
  rejected(
    CHECKOUT,
    "",
    inPod({ containers: [{ name: "side" }] }),
    'The Deployment "checkout" is invalid: spec.template.spec.containers[0].image: Required value',
  );
  rejected(
    CHECKOUT,
    "",
    inPod({ containers: [{ $patch: "delete", name: "app" }] }),
    "error: the $patch directive is not supported in this lab",
  );
});

test("null deletes a key under merge and strategic", () => {
  for (const type of ["--type=merge", "--type=strategic"]) {
    const spec = svcSpec(patched(RECOMMENDATIONS, type, { spec: { selector: null } }));
    assert.ok(!("selector" in spec), type);
    assert.equal(spec.clusterIP, "10.96.22.7");
  }
});

test("strategic merges Service ports by port and puts new ports first", () => {
  const renamed = patched(RECOMMENDATIONS, "", {
    spec: { ports: [{ name: "http", port: 80, targetPort: 8080 }] },
  });
  const http = { name: "http", port: 80, targetPort: 8080, protocol: "TCP" };
  assert.deepEqual(svcSpec(renamed).ports, [http]);

  const added = patched(
    RECOMMENDATIONS,
    "",
    { spec: { ports: [{ name: "alt", port: 81 }] } },
    renamed,
  );
  assert.deepEqual(svcSpec(added).ports, [{ name: "alt", port: 81 }, http]);

  // Same input and output as `kubectl patch --local --type=strategic`.
  const seeded = patched(RECOMMENDATIONS, "--type=merge", {
    spec: {
      ports: [
        { name: "a", port: 1 },
        { name: "b", port: 2 },
        { name: "d", port: 4 },
      ],
    },
  });
  const mixed = patched(
    RECOMMENDATIONS,
    "",
    {
      spec: {
        ports: [
          { name: "B", port: 2 },
          { name: "c", port: 3 },
          { name: "e", port: 5 },
        ],
      },
    },
    seeded,
  );
  assert.deepEqual(
    (svcSpec(mixed).ports as { name: string }[]).map((p) => p.name),
    ["a", "B", "c", "e", "d"],
  );
});

test("Service ports are validated", () => {
  const invalid = 'The Service "recommendations" is invalid: ';
  rejected(
    RECOMMENDATIONS,
    "",
    { spec: { ports: [{ port: 8080 }] } },
    `${invalid}\n* spec.ports[0].name: Required value\n* spec.ports[1].name: Required value`,
  );
  rejected(
    RECOMMENDATIONS,
    "--type=merge",
    { spec: { ports: null } },
    `${invalid}spec.ports: Required value`,
  );
  rejected(
    RECOMMENDATIONS,
    "--type=merge",
    { spec: { ports: [{ targetPort: 8080 }] } },
    `${invalid}spec.ports[0].port: Invalid value: 0: must be between 1 and 65535, inclusive`,
  );
});

test("json applies every RFC 6902 operation in order", () => {
  const shell = patched(RECOMMENDATIONS, "--type=json", [
    { op: "test", path: "/spec/ports/0", value: { targetPort: 80, protocol: "TCP", port: 80 } },
    { op: "replace", path: "/spec/ports/0/targetPort", value: 8080 },
    { op: "add", path: "/spec/ports/0/name", value: "http" },
    { op: "add", path: "/spec/ports/-", value: { name: "alt", port: 81 } },
    { op: "add", path: "/metadata/annotations", value: {} },
    { op: "add", path: "/metadata/annotations/lab~1a~0b", value: "x" },
    { op: "copy", from: "/spec/selector/app", path: "/spec/selector/tier" },
    { op: "move", from: "/spec/selector/app", path: "/spec/selector/name" },
    { op: "remove", path: "/spec/ports/1" },
  ]);
  const obj = find(shell, "Service", "shop", "recommendations");
  assert.deepEqual(obj.spec?.ports, [
    { port: 80, targetPort: 8080, protocol: "TCP", name: "http" },
  ]);
  assert.deepEqual(obj.spec?.selector, { tier: "recommendations", name: "recommendations" });
  assert.deepEqual(obj.metadata.annotations, { "lab/a~b": "x" });
});

test("json rejects bad operations without applying the earlier ones", () => {
  const good = { op: "replace", path: "/spec/ports/0/targetPort", value: 8080 };
  for (const bad of [
    { op: "replace", path: "/spec/nope/x", value: 1 },
    { op: "remove", path: "/spec/nope" },
    { op: "replace", path: "/spec/ports/1", value: {} },
    { op: "test", path: "/spec/ports/0/port", value: 1 },
    { op: "add", path: "/spec/x" },
    { op: "nope", path: "/spec" },
  ]) {
    rejected(RECOMMENDATIONS, "--type=json", [good, bad], REJECTED);
  }
  rejected(
    CHECKOUT,
    "--type=json",
    [{ op: "remove", path: "/spec/template/spec/containers/0/image" }],
    'The Deployment "checkout" is invalid: spec.template.spec.containers[0].image: Required value',
  );
});

test("the patch body must match the patch type", () => {
  rejected(
    CHECKOUT,
    "--type=json",
    { spec: {} },
    "Error from server (BadRequest): error decoding patch: json: cannot unmarshal object into Go value of type []handlers.jsonPatchOp",
  );
  rejected(
    CHECKOUT,
    "--type=merge",
    [1],
    "Error from server (BadRequest): error decoding patch: json: cannot unmarshal array into Go value of type map[string]interface {}",
  );
});

test("custom resources reject strategic, including as the default", () => {
  const patch = { spec: { ipam: { podCIDRs: ["10.244.2.0/24"] } } };
  for (const type of ["", "--type=strategic"]) {
    rejected(
      "patch ciliumnode node2",
      type,
      patch,
      "error: application/strategic-merge-patch+json is not supported by cilium.io/v2, Kind=CiliumNode: the body of the request was in an unknown format - accepted media types include: application/json-patch+json, application/merge-patch+json, application/apply-patch+yaml",
    );
  }
  const shell = patched("patch ciliumnode node2", "--type=merge", patch);
  assert.deepEqual(find(shell, "CiliumNode", undefined, "node2").spec, patch.spec);
});

test("a batch/v1 CronJob accepts a plain patch and merges containers by name", () => {
  const manifest = {
    apiVersion: "batch/v1",
    kind: "CronJob",
    metadata: { name: "backup" },
    spec: {
      schedule: "0 * * * *",
      jobTemplate: {
        spec: { template: { spec: { containers: [{ name: "app", image: "backup:1" }] } } },
      },
    },
  };
  const { shell } = applyManifestText(createShell(), JSON.stringify(manifest));
  const next = patched(
    "patch CronJob backup",
    "",
    { spec: { jobTemplate: { spec: { template: { spec: ADD_ENV.spec.template.spec } } } } },
    shell,
  );
  const spec = JSON.stringify(find(next, "CronJob", undefined, "backup").spec);
  assert.match(spec, /"image":"backup:1","env":\[\{"name":"A","value":"1"\}\]/);
});

test("strategic support follows the API group, not the .k8s.io suffix", () => {
  for (const builtIn of [
    "v1",
    "apps/v1",
    "batch/v1",
    "policy/v1",
    "autoscaling/v2",
    "networking.k8s.io/v1",
    "rbac.authorization.k8s.io/v1",
  ]) {
    assert.ok(supportsStrategic(builtIn), builtIn);
  }
  for (const custom of [
    "cilium.io/v2",
    "gateway.networking.k8s.io/v1",
    "inference.networking.k8s.io/v1alpha2",
    "multicluster.x-k8s.io/v1alpha1",
  ]) {
    assert.ok(!supportsStrategic(custom), custom);
  }
});

test("an unknown type and a rename are rejected", () => {
  rejected(
    CHECKOUT,
    "--type=foo",
    {},
    'error: --type must be one of [json merge strategic], not "foo"',
  );
  rejected(
    CHECKOUT,
    "--type=merge",
    { metadata: { name: "zzz" } },
    "Error from server (BadRequest): the name of the object (zzz) does not match the name on the URL (checkout)",
  );
});
