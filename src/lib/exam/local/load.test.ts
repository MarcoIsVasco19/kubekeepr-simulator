import assert from "node:assert/strict";
import { X509Certificate, createPrivateKey } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { execScript } from "../../sim/engine.ts";
import type { KubeObject } from "../../sim/model.ts";
import { NODE_ALIAS_LABEL } from "../../sim/nodes.ts";
import { createShell } from "../../sim/seed.ts";
import { LAB_TLS_CRT, LAB_TLS_KEY } from "../../sim/tls.ts";
import { questions } from "../questions.ts";
import { gradeWorld } from "./grade.ts";
import { LOCAL_GRADE_DISABLED, localGradingEnabled, runLocalGrade } from "./live-grade.ts";
import { worldFromClusterObjects } from "./load.ts";
import { materializeWorkspace } from "./materialize.ts";
import { labNamespaces, seedManifest, seedObjects } from "./manifests.ts";
import { GRADE_RESOURCES, isMissingResourceError, kubectlFailureMessage, kubectlGetArgs } from "./resources.ts";
import { liveSolution } from "../../../../scripts/apply-solutions.ts";

// Another self-signed certificate with the same subject as the lab one.
const OTHER_CRT = `-----BEGIN CERTIFICATE-----
MIIBrzCCAVWgAwIBAgIUNSAmM0VqEuuRZUe0m1qzvsvN714wCgYIKoZIzj0EAwIw
LjERMA8GA1UECgwIQ0tORSBMYWIxGTAXBgNVBAMMEHNob3AuZXhhbXBsZS5jb20w
IBcNMjYxMjI5MTQwMzQ3WhgPMjEyNjEyMDUxNDAzNDdaMC4xETAPBgNVBAoMCENL
TkUgTGFiMRkwFwYDVQQDDBBzaG9wLmV4YW1wbGUuY29tMFkwEwYHKoZIzj0CAQYI
KoZIzj0DAQcDQgAEBnPWZtOBIiwhQ1oOsWZDNVsSfmhosj3po60j9AZib3a9lxce
WMBvtNim3vc7tfjWP4VHGvYHnkoKdx1NCY97V6NPME0wHQYDVR0OBBYEFKh0epJJ
Kahry09Lq9GKUrSOi1guMA8GA1UdEwEB/wQFMAMBAf8wGwYDVR0RBBQwEoIQc2hv
cC5leGFtcGxlLmNvbTAKBggqhkjOPQQDAgNIADBFAiEAs1aiaH/3u5blrxlDSYz2
3C5fuhdQkVxeV/wCHGr0ZkcCIH2lFrVM3HWS4p/sA2u90LzxzAMXwkVQXfmMz1Nv
vS0n
-----END CERTIFICATE-----
`;

function objectsOf(shell: ReturnType<typeof createShell>, ctx: "cluster1" | "cluster2"): KubeObject[] {
  return shell.world.clusters[ctx].objects;
}

test("kind and minikube node names map to node1–node3", () => {
  const samples = [
    ["cluster1-control-plane", "node1"],
    ["cluster1-worker", "node2"],
    ["cluster1-worker2", "node3"],
    ["minikube", "node1"],
    ["minikube-m02", "node2"],
    ["minikube-m03", "node3"],
  ] as const;
  const raw = samples.map(([name, alias]) => ({
    apiVersion: "v1",
    kind: "Node",
    metadata: {
      name,
      labels: { [NODE_ALIAS_LABEL]: alias, role: alias === "node2" ? "egress" : "worker" },
    },
  }));
  const world = worldFromClusterObjects({ cluster1: raw, cluster2: [] });
  const names = world.clusters.cluster1.objects.map((obj) => obj.metadata.name);
  assert.deepEqual(names, ["node1", "node2", "node3", "node1", "node2", "node3"]);
  for (const node2 of [world.clusters.cluster1.objects[1], world.clusters.cluster1.objects[4]]) {
    assert.equal(node2.metadata.labels?.role, "egress");
    assert.equal(node2.metadata.labels?.[NODE_ALIAS_LABEL], "node2");
  }
});

test("secret data from kubectl is decoded into stringData", () => {
  const world = worldFromClusterObjects({
    cluster1: [
      {
        apiVersion: "v1",
        kind: "Secret",
        type: "kubernetes.io/tls",
        metadata: { name: "shop-tls", namespace: "edge" },
        data: { "tls.crt": Buffer.from(LAB_TLS_CRT).toString("base64") },
      },
    ],
    cluster2: [],
  });
  const secret = world.clusters.cluster1.objects[0];
  assert.equal(secret.stringData?.["tls.crt"], LAB_TLS_CRT);
});

test("kubectl reads are a fixed argument list", () => {
  const args = kubectlGetArgs("cluster1", { resource: "ciliumnodes.cilium.io", namespaced: false });
  assert.deepEqual(args, ["--context", "cluster1", "get", "ciliumnodes.cilium.io", "-o", "json"]);
  const namespaced = GRADE_RESOURCES.find((query) => query.resource === "secrets");
  assert.ok(namespaced);
  const secretArgs = kubectlGetArgs("cluster2", namespaced);
  assert.deepEqual(secretArgs, ["--context", "cluster2", "get", "secrets", "-o", "json", "--all-namespaces"]);
  for (const query of GRADE_RESOURCES) {
    const built = kubectlGetArgs("cluster1", query).join(" ");
    assert.equal(built.includes(";") || built.includes("|") || built.includes("$"), false);
  }
});

test("an empty kubectl stderr does not hide the spawn error", () => {
  assert.equal(kubectlFailureMessage("", "spawn kubectl ENOENT"), "spawn kubectl ENOENT");
  assert.equal(kubectlFailureMessage("connection refused", "ignored"), "connection refused");
});

test("a missing CRD is not a failed cluster read", () => {
  assert.equal(
    isMissingResourceError(`error: the server doesn't have a resource type "ciliumnodes"`),
    true,
  );
  assert.equal(isMissingResourceError("The connection to the server was refused"), false);
});

test("fresh seed fails every task", () => {
  const shell = createShell();
  const report = gradeWorld(
    worldFromClusterObjects({
      cluster1: objectsOf(shell, "cluster1"),
      cluster2: objectsOf(shell, "cluster2"),
    }),
  );
  assert.equal(report.score, 0);
  assert.equal(report.passed, false);
  assert.equal(report.tasks.length, 20);
  for (const task of report.tasks) {
    assert.equal(task.earned, 0, task.title);
  }
});

test("solved clusters pass after kind names and secret data are loaded back", () => {
  let shell = createShell();
  for (const question of questions) shell = execScript(shell, question.solution);
  const renames: Record<string, string> = {
    node1: "cluster1-control-plane",
    node2: "cluster1-worker",
    node3: "cluster1-worker2",
  };
  const disguise = (objects: KubeObject[]): KubeObject[] =>
    objects.map((obj) => {
      const copy = structuredClone(obj);
      const renamed = renames[copy.metadata.name];
      if ((copy.kind === "Node" || copy.kind === "CiliumNode") && renamed) {
        copy.metadata = { ...copy.metadata, name: renamed };
      }
      if (copy.kind === "Secret" && copy.stringData) {
        const data: Record<string, string> = {};
        for (const [key, value] of Object.entries(copy.stringData)) {
          data[key] = Buffer.from(value).toString("base64");
        }
        copy.data = data;
        delete copy.stringData;
      }
      return copy;
    });

  const world = worldFromClusterObjects({
    cluster1: disguise(objectsOf(shell, "cluster1")),
    cluster2: disguise(objectsOf(shell, "cluster2")),
  });
  const node2 = world.clusters.cluster1.objects.find(
    (obj) => obj.kind === "Node" && obj.metadata.labels?.[NODE_ALIAS_LABEL] === "node2",
  );
  assert.equal(node2?.metadata.name, "node2");
  const report = gradeWorld(world);
  const failed = report.tasks.filter((task) => task.earned !== task.weight);
  assert.deepEqual(
    failed.map((task) => `${task.title}: ${task.checks.filter((check) => !check.ok).map((check) => check.label).join(", ")}`),
    [],
  );
  assert.equal(report.score, 100);
  assert.equal(report.passed, true);
});

test("seed manifests are safe to apply on kind and minikube", () => {
  const manifest = seedManifest("cluster1");
  assert.equal(/^kind: Node$/m.test(manifest), false);
  assert.equal(
    seedObjects("cluster1").some((obj) => obj.kind === "Service" && obj.metadata.name === "kube-dns"),
    false,
  );
  assert.equal(manifest.includes("nodeName:"), false);
  assert.equal(manifest.includes("10.99.2.0/24"), true);
  assert.equal(seedManifest("cluster2").includes("10.244.0.0/16"), true);
  const namespaces = labNamespaces("cluster1");
  assert.ok(namespaces.includes("shop"));
  assert.ok(namespaces.includes("telco"));
  assert.equal(namespaces.includes("kube-system"), false);
  const upf = seedObjects("cluster1").find((obj) => obj.kind === "Pod" && obj.metadata.name === "upf");
  assert.equal(upf?.spec?.nodeName, undefined);
});

test("production grading stays off unless CKNE_LOCAL=1", async () => {
  assert.equal(localGradingEnabled({ NODE_ENV: "production" }), false);
  assert.equal(localGradingEnabled({ NODE_ENV: "production", CKNE_LOCAL: "0" }), false);
  assert.equal(localGradingEnabled({ NODE_ENV: "production", CKNE_LOCAL: "1" }), true);
  assert.equal(localGradingEnabled({ NODE_ENV: "development" }), true);

  let loaded = false;
  const blocked = await runLocalGrade({ NODE_ENV: "production" }, async () => {
    loaded = true;
    return createShell().world;
  });
  assert.equal(loaded, false);
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.equal(blocked.error, LOCAL_GRADE_DISABLED);
});

test("a live grade returns the report and not cluster objects or secrets", async () => {
  const shell = createShell();
  shell.world.clusters.cluster1.objects.push({
    apiVersion: "v1",
    kind: "Secret",
    type: "kubernetes.io/tls",
    metadata: { name: "shop-tls", namespace: "edge" },
    stringData: { "tls.crt": LAB_TLS_CRT, "tls.key": LAB_TLS_KEY },
    data: { "tls.crt": Buffer.from(LAB_TLS_CRT).toString("base64") },
  });
  const response = await runLocalGrade({ NODE_ENV: "production", CKNE_LOCAL: "1" }, async () => shell.world);
  assert.equal(response.ok, true);
  if (!response.ok) return;
  assert.deepEqual(Object.keys(response).sort(), ["ok", "report"]);
  assert.equal(response.report.tasks.length, 20);
  const encoded = JSON.stringify(response);
  assert.equal(encoded.includes("-----BEGIN "), false);
  assert.equal(encoded.includes(Buffer.from(LAB_TLS_CRT).toString("base64")), false);
  assert.equal(encoded.includes("stringData"), false);
  assert.equal(encoded.includes("\"kind\""), false);
  assert.equal("world" in response, false);
});

test("protected *.k8s.io CRDs carry the approval annotation", () => {
  const text = readFileSync("local/crds/ckne.yaml", "utf8");
  const protectedDocs = text.split(/^---$/m).filter((doc) => {
    const group = doc.match(/^\s+group:\s+(\S+)/m)?.[1];
    return Boolean(group?.endsWith(".k8s.io"));
  });
  assert.equal(protectedDocs.length, 4);
  for (const doc of protectedDocs) {
    assert.match(doc, /api-approved\.kubernetes\.io:\s+\S+/);
  }
});

test("live TLS solution stores the lab certificate files", () => {
  const tls = questions.find((question) => question.id === "tls");
  assert.ok(tls);
  const script = liveSolution(tls.solution);
  assert.match(script, /kubectl -n edge create secret tls shop-tls /);
  assert.match(script, / --cert=local\/workspace\/opt\/course\/18\/tls\.crt /);
  assert.match(script, / --key=local\/workspace\/opt\/course\/18\/tls\.key$/m);
});

test("the lab certificate and key are a real pair for shop.example.com", () => {
  const crt = new X509Certificate(LAB_TLS_CRT);
  assert.equal(crt.checkPrivateKey(createPrivateKey(LAB_TLS_KEY)), true);
  assert.equal(crt.checkHost("shop.example.com"), "shop.example.com");
  assert.ok(new Date(crt.validTo).getFullYear() > 2100);
});

test("the TLS task accepts only the issued certificate", () => {
  const tls = questions.find((question) => question.id === "tls");
  assert.ok(tls);
  const certificateCheck = (crt: string): boolean | undefined => {
    const shell = createShell();
    shell.world.clusters.cluster1.objects.push({
      apiVersion: "v1",
      kind: "Secret",
      type: "kubernetes.io/tls",
      metadata: { name: "shop-tls", namespace: "edge" },
      stringData: { "tls.crt": crt },
    });
    return tls.grade(shell).find((check) => check.label === "Secret contains the issued certificate")?.ok;
  };
  assert.equal(certificateCheck(LAB_TLS_CRT), true);
  assert.equal(certificateCheck(LAB_TLS_CRT.trimEnd().replaceAll("\n", "\r\n")), true);
  assert.equal(certificateCheck("-----BEGIN CERTIFICATE-----\nCKNELAB-SHOP-CERT\n-----END CERTIFICATE-----\n"), false);
  assert.equal(certificateCheck(OTHER_CRT), false);
  assert.equal(certificateCheck(""), false);
});

test("evidence files materialize under local/workspace/opt/course", () => {
  const root = mkdtempSync(join(tmpdir(), "ckne-workspace-"));
  try {
    const written = materializeWorkspace(root);
    const crt = written.find((path) => path.endsWith("opt/course/18/tls.crt"));
    const key = written.find((path) => path.endsWith("opt/course/18/tls.key"));
    assert.ok(crt);
    assert.ok(key);
    assert.equal(crt.includes(`${join("local", "workspace", "opt", "course")}`), true);
    assert.equal(readFileSync(crt, "utf8"), LAB_TLS_CRT);
    assert.equal(readFileSync(key, "utf8"), LAB_TLS_KEY);
    assert.equal(readFileSync(join(root, "local/workspace/opt/course/3/ip-route.txt"), "utf8").includes("10.99.2.0/24"), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
