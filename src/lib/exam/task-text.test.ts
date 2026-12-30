import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { NAMESPACES_URL, questions } from "./questions.ts";
import { copySpans, taskText } from "./task-text.ts";

const copied = (text: string) =>
  copySpans(text)
    .filter((span) => span.copy)
    .map((span) => span.text);

test("only the desktop drops the local workspace hints", () => {
  const hinted = questions.filter((question) => question.prompt.includes("Local cluster mode:"));
  assert.ok(hinted.length > 0);
  for (const { prompt, solution } of questions) {
    for (const text of [prompt, solution]) {
      assert.equal(taskText(text, "sim"), text);
      assert.equal(taskText(text, "local"), text);
      assert.equal(taskText(text, "desktop").includes("local/workspace"), false);
    }
    if (!prompt.includes("Local cluster mode:")) assert.equal(taskText(prompt, "desktop"), prompt);
  }
  assert.equal(taskText("a\n\nLocal cluster mode: x.\n\nb", "desktop"), "a\n\nb");
});

test("splitting a task never changes its text", () => {
  for (const { prompt } of questions) {
    assert.equal(
      copySpans(prompt)
        .map((span) => span.text)
        .join(""),
      prompt,
    );
  }
});

test("commands copy whole", () => {
  assert.deepEqual(copied("cat /opt/course/3/ip-route.txt"), ["cat /opt/course/3/ip-route.txt"]);
  assert.deepEqual(copied("from those files (kubectl create secret tls)."), ["kubectl create secret tls"]);
});

test("names copy without the punctuation around them, and prose does not copy", () => {
  assert.deepEqual(copied("- cidr is 10.244.0.0/16, on shop/api."), ["10.244.0.0/16", "shop/api"]);
  assert.deepEqual(copied("Set the annotation:\nk8s.v1.cni.cncf.io/networks=lowlat"), [
    "k8s.v1.cni.cncf.io/networks=lowlat",
  ]);
  assert.deepEqual(copied("- one HTTP listener named http, port 80"), ["http"]);
  assert.deepEqual(copied("Pod must be multi-homed. Do not recreate it with a new name."), []);
});

test("every task links to documentation that the desktop's Firefox allows", () => {
  const file = new URL("../../../exam/desktop/etc/firefox/policies/policies.json", import.meta.url);
  const allowed: string[] = JSON.parse(readFileSync(file, "utf8")).policies.WebsiteFilter.Exceptions;
  const opens = (url: string) =>
    url.startsWith("https://") &&
    allowed.some((rule) => (rule.endsWith("*") ? url.startsWith(rule.slice(0, -1)) : url === rule));
  assert.ok(opens(NAMESPACES_URL));
  for (const { id, concepts, namespaces, prompt } of questions) {
    assert.ok(concepts.length >= 1 && concepts.length <= 3, id);
    for (const { url } of concepts) assert.ok(opens(url), `${id}: ${url}`);
    for (const name of namespaces) assert.ok(prompt.includes(name), `${id}: ${name}`);
    assert.equal(prompt.includes("Docs:"), false, id);
  }
});
