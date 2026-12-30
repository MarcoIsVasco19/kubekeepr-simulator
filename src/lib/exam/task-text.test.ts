import assert from "node:assert/strict";
import { test } from "node:test";
import { questions } from "./questions.ts";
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
