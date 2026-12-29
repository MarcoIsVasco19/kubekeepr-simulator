#!/usr/bin/env node
/**
 * Browser checks for CKNE Lab. Same script locally and in CI.
 *
 *   BASE_URL=http://127.0.0.1:<port> node scripts/e2e-playwright.mjs
 *
 * PLAYWRIGHT_SUITE=app        simulator + local UI against a solved cluster (default)
 * PLAYWRIGHT_SUITE=prod-off   production server without CKNE_LOCAL
 * PLAYWRIGHT_SUITE=prod-on    production server with CKNE_LOCAL=1
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { spawnSync } from "node:child_process";
import { findGradeLeak } from "./e2e-grade-leak.mjs";

const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:8080";
const SUITE = process.env.PLAYWRIGHT_SUITE || "app";
const OUT = process.env.PLAYWRIGHT_OUT || "artifacts/e2e/playwright";
const TRACE = join(OUT, `${SUITE}-trace.zip`);

mkdirSync(OUT, { recursive: true });

function fail(message) {
  throw new Error(message);
}

async function withPage(run) {
  const browser = await chromium.launch();
  const context = await browser.newContext();
  await context.tracing.start({ screenshots: true, snapshots: true });
  const page = await context.newPage();
  const posts = [];
  page.on("response", async (response) => {
    if (response.request().method() !== "POST") return;
    try {
      posts.push({ url: response.url(), status: response.status(), body: await response.text() });
    } catch {
      posts.push({ url: response.url(), status: response.status(), body: "" });
    }
  });
  try {
    await run(page, posts);
    await context.tracing.stop();
  } catch (error) {
    await context.tracing.stop({ path: TRACE });
    await page.screenshot({ path: join(OUT, `${SUITE}-failure.png`), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    await browser.close();
  }
}

async function openLobby(page) {
  await page.goto(BASE_URL, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Certified Kubernetes Network Engineer" }).waitFor();
}

async function startSession(page, runtime, mode) {
  await openLobby(page);
  await page.getByRole("button", { name: runtime === "local" ? "Local clusters" : "Browser simulator" }).click();
  await page.getByRole("button", { name: mode === "exam" ? "Start 120-minute exam" : "Practice, untimed" }).click();
  await page.getByRole("button", { name: "End" }).waitFor();
}

async function checkCluster(page) {
  const button = page.getByRole("button", { name: "Check my cluster" }).first();
  await button.click();
  await page.getByRole("button", { name: /Check my cluster|Checking/ }).first().waitFor();
}

function assertNoSecrets(bodies) {
  for (const body of bodies) {
    const leak = findGradeLeak(body);
    if (leak) fail(`grade response leaked cluster material: ${leak}`);
  }
}

async function runAppSuite(page) {
  await startSession(page, "sim", "practice");
  await page.getByLabel("Command").fill("kubectl get nodes");
  await page.getByLabel("Command").press("Enter");
  await page.getByText("node1").first().waitFor();
  await page.getByRole("button", { name: "Apply the solution" }).click();
  await page.getByText("Pass ·").first().waitFor();

  await page.getByRole("link", { name: "CKNE Lab" }).click();
  await page.getByRole("button", { name: "Local clusters" }).click();
  await page.getByRole("button", { name: "Practice, untimed" }).click();
  await checkCluster(page);
  try {
    await page.getByText("100/100").waitFor({ timeout: 30_000 });
  } catch {
    // A suspended browser request can drop the first grade without a score.
    await checkCluster(page);
    await page.getByText("100/100").waitFor({ timeout: 30_000 });
  }

  await page.goto(BASE_URL, { waitUntil: "networkidle" });
  await startSession(page, "local", "exam");
  await page.getByRole("button", { name: "End" }).click();
  await page.getByRole("button", { name: "End and score" }).click();
  // getByText("SCORE") also matches the confirm dialog's "End and score".
  await page.getByText("SCORE", { exact: true }).waitFor({ timeout: 60_000 });
  await page.getByText("exam report").waitFor();
  await page.getByText("/100").waitFor();

  await page.goto(BASE_URL, { waitUntil: "networkidle" });
  spawnSync("kubectl", ["config", "rename-context", "cluster1", "cluster1-e2e-hidden"], { stdio: "inherit" });
  try {
    await startSession(page, "local", "exam");
    await page.getByRole("button", { name: "End" }).click();
    await page.getByRole("button", { name: "End and score" }).click();
    await page.getByRole("alert").waitFor({ timeout: 30_000 });
    await page.getByRole("button", { name: "End" }).waitFor();
    const alert = await page.getByRole("alert").innerText();
    if (!/cluster|kubectl|context|disabled|read/i.test(alert)) {
      fail(`failed read did not keep a clear error on screen: ${alert}`);
    }
  } finally {
    spawnSync("kubectl", ["config", "rename-context", "cluster1-e2e-hidden", "cluster1"], { stdio: "inherit" });
  }
}

async function runProdOff(page, posts) {
  await startSession(page, "local", "practice");
  await checkCluster(page);
  await page.getByRole("alert").waitFor({ timeout: 30_000 });
  const alert = await page.getByRole("alert").innerText();
  if (!alert.includes("CKNE_LOCAL=1")) fail(`production without CKNE_LOCAL did not refuse grading: ${alert}`);
  const bodies = posts.map((post) => post.body).join("\n");
  if (!bodies.includes("Local cluster grading is disabled")) {
    fail("production grade response did not include the disabled error");
  }
  assertNoSecrets(posts.map((post) => post.body));
  if (bodies.includes('"report"') || bodies.includes('"score"') || bodies.includes('"checks"')) {
    fail("disabled production grade returned a report");
  }
}

async function runProdOn(page, posts) {
  await startSession(page, "local", "practice");
  await checkCluster(page);
  await page.getByText("/100").waitFor({ timeout: 30_000 });
  const bodies = posts.map((post) => post.body).join("\n");
  // Production server functions arrive in TanStack Start's serialized payload,
  // so "ok" is a key rather than the plain JSON `"ok":true`.
  const plainOk = bodies.includes('"ok":true') || bodies.includes('"ok": true');
  const serializedOk = bodies.includes('"ok"') && bodies.includes('"report"');
  if (!plainOk && !serializedOk) {
    fail(`CKNE_LOCAL=1 grade did not return ok: ${bodies.slice(0, 500)}`);
  }
  if (!bodies.includes('"score"') || !bodies.includes('"checks"')) {
    fail("CKNE_LOCAL=1 grade did not return score and checks");
  }
  assertNoSecrets(posts.map((post) => post.body));
}

await withPage(async (page, posts) => {
  if (SUITE === "prod-off") await runProdOff(page, posts);
  else if (SUITE === "prod-on") await runProdOn(page, posts);
  else await runAppSuite(page);
});

console.log(`playwright ${SUITE} ok`);
