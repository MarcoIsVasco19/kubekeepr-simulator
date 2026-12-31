#!/usr/bin/env node
/**
 * Browser checks for KubeKeepr. Same script locally and in CI.
 *
 *   BASE_URL=http://127.0.0.1:<port> node scripts/e2e-playwright.mjs
 *
 * PLAYWRIGHT_SUITE=app        simulator + local UI against a solved cluster (default)
 * PLAYWRIGHT_SUITE=sim        browser simulator only; needs no cluster
 * PLAYWRIGHT_SUITE=prod-off   production server without CKNE_LOCAL
 * PLAYWRIGHT_SUITE=prod-on    production server with CKNE_LOCAL=1
 * PLAYWRIGHT_SUITE=desktop    exam desktop against a solved cluster (needs npm run exam:up)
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
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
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

const RUNTIME_BUTTON = { desktop: "Exam desktop", sim: "Browser simulator", local: "Local clusters" };

async function startSession(page, runtime, mode) {
  await openLobby(page);
  await page.getByRole("button", { name: RUNTIME_BUTTON[runtime] }).click();
  await page.getByRole("button", { name: mode === "exam" ? "Start 120-minute exam" : "Practice, untimed" }).click();
  await page.getByRole("button", { name: "End", exact: true }).waitFor();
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

async function runSim(page) {
  await startSession(page, "sim", "practice");
  const doc = page.getByTestId("task-header").getByRole("link", { name: "ippool", exact: true });
  const href = await doc.getAttribute("href");
  if (!href?.startsWith("https://docs.tigera.io/calico/")) fail(`the ippool link goes to ${href}`);
  if ((await doc.getAttribute("target")) !== "_blank") fail("a documentation link would leave the session");
  await page.getByLabel("Command").fill("kubectl get nodes");
  await page.getByLabel("Command").press("Enter");
  await page.getByText("node1").first().waitFor();
  await page.getByRole("button", { name: "Apply the solution" }).click();
  await page.getByText("Pass ·").first().waitFor();
}

async function runAppSuite(page) {
  await runSim(page);

  await page.getByRole("link", { name: "KubeKeepr" }).click();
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
  await page.getByRole("button", { name: "End", exact: true }).click();
  await page.getByRole("button", { name: "End and score" }).click();
  // getByText("SCORE") also matches the confirm dialog's "End and score".
  await page.getByText("SCORE", { exact: true }).waitFor({ timeout: 60_000 });
  await page.getByText("exam report").waitFor();
  await page.getByText("/100").waitFor();

  await page.goto(BASE_URL, { waitUntil: "networkidle" });
  spawnSync("kubectl", ["config", "rename-context", "cluster1", "cluster1-e2e-hidden"], { stdio: "inherit" });
  try {
    await startSession(page, "local", "exam");
    await page.getByRole("button", { name: "End", exact: true }).click();
    await page.getByRole("button", { name: "End and score" }).click();
    await page.getByRole("alert").waitFor({ timeout: 30_000 });
    await page.getByRole("button", { name: "End", exact: true }).waitFor();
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
  // e2e-ci.sh plants a desktop state file with this password.
  if (bodies.includes("leaktest")) fail("production without CKNE_LOCAL returned the desktop password");
  if (!bodies.includes("exam desktop only works in a browser on the computer")) fail("the desktop route did not report itself disabled");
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

function docker(...args) {
  const result = spawnSync("docker", ["compose", "-p", "ckne-exam", ...args], { encoding: "utf8" });
  if (result.status !== 0) fail(`docker compose ${args.join(" ")} failed: ${result.stderr}`);
  return result.stdout;
}

const onDesktop = (...args) => docker("exec", "-T", "-u", "candidate", "-e", "DISPLAY=:1", "desktop", ...args);

async function waitForDesktop(page, state) {
  await page.locator(`[data-testid="exam-desktop"][data-state="${state}"]`).waitFor({ timeout: 60_000 });
}

/** Type into a terminal on the remote desktop, then read the result from inside the container. */
async function typeOnDesktop(page) {
  onDesktop("rm", "-f", "/tmp/e2e-paste");
  docker("exec", "-d", "-u", "candidate", "-e", "DISPLAY=:1", "desktop", "xfce4-terminal", "--maximize");
  await page.waitForTimeout(3_000);
  await page.getByRole("button", { name: "ssh ckne1" }).click();
  await page.getByText("Copied to the desktop").waitFor();
  await page.locator('[data-testid="exam-desktop"] canvas').click();
  await page.keyboard.type("cat > /tmp/e2e-paste", { delay: 20 });
  // The remote terminal fetches the clipboard asynchronously, so keys sent at once overtake the paste.
  for (const key of ["Enter", "Control+Shift+V", "Enter", "Control+D"]) {
    await page.keyboard.press(key);
    await page.waitForTimeout(700);
  }
  let pasted = "";
  for (let i = 0; i < 20 && !pasted; i += 1) {
    await page.waitForTimeout(250);
    pasted = onDesktop("sh", "-c", "cat /tmp/e2e-paste 2>/dev/null || true").trim();
  }
  if (pasted !== "ssh ckne1") fail(`typing and pasting on the desktop gave ${JSON.stringify(pasted)}`);
}

/** Open two of a task's links. The second has to reach the Firefox that the first one started. */
async function openDocsOnDesktop(page) {
  const visited = `
import glob, shutil, sqlite3, sys
for path in glob.glob("/home/candidate/**/places.sqlite", recursive=True, include_hidden=True):
    for suffix in ("", "-wal"):
        try: shutil.copy(path + suffix, "/tmp/e2e-places.sqlite" + suffix)
        except FileNotFoundError: pass
    for (url,) in sqlite3.connect("/tmp/e2e-places.sqlite").execute("select url from moz_places"): print(url)
`;
  for (const name of ["ippool", "overlay-networking"]) {
    const link = page.getByTestId("task-header").getByRole("link", { name, exact: true });
    const url = await link.getAttribute("href");
    await link.click();
    await page.getByText("Opened in Firefox on the desktop").waitFor();
    let seen = "";
    for (let i = 0; i < 40 && !seen.split("\n").includes(url); i += 1) {
      await page.waitForTimeout(1_000);
      seen = onDesktop("python3", "-c", visited);
    }
    if (!seen.split("\n").includes(url)) fail(`Firefox on the desktop did not open ${url}. It has: ${seen}`);
  }
}

async function runDesktop(page) {
  await startSession(page, "desktop", "exam");
  await waitForDesktop(page, "connected");
  if (await page.getByText("Show the solution").count()) fail("exam mode offered a solution before the end");
  await typeOnDesktop(page);
  await openDocsOnDesktop(page);
  await page.screenshot({ path: join(OUT, "desktop.png") });

  // Compose is slower to stop the container than the page is to notice.
  docker("restart", "desktop");
  await waitForDesktop(page, "connected");
  await page.reload();
  await waitForDesktop(page, "connected");

  await page.getByRole("button", { name: "End", exact: true }).click();
  await page.getByRole("button", { name: "End and score" }).click();
  await page.getByText("SCORE", { exact: true }).waitFor({ timeout: 60_000 });
  await page.getByText("100/100").waitFor();
}

await withPage(async (page, posts) => {
  if (SUITE === "sim") await runSim(page);
  else if (SUITE === "prod-off") await runProdOff(page, posts);
  else if (SUITE === "prod-on") await runProdOn(page, posts);
  else if (SUITE === "desktop") await runDesktop(page);
  else await runAppSuite(page);
});

console.log(`playwright ${SUITE} ok`);
