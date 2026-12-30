import assert from "node:assert/strict";
import { createServer, type AddressInfo } from "node:net";
import { test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { examDesktopStatus, isLoopback } from "./desktop.server.ts";

const PASSWORD = "Ab3dEf9h";
const dev = { NODE_ENV: "development" };

async function withPort(run: (port: number) => Promise<void>) {
  const server = createServer((socket) => socket.destroy());
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await run((server.address() as AddressInfo).port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const LOCAL = "127.0.0.1";

test("only a browser on this computer gets an answer, and others do not cause a read", async () => {
  for (const ip of ["192.168.1.20", "10.0.0.5", "::ffff:192.168.1.20", "fe80::1", undefined]) {
    assert.equal(isLoopback(ip), false, String(ip));
    const status = await examDesktopStatus(dev, ip, () => assert.fail("the state file was read"));
    assert.equal(status.state, "disabled");
  }
  for (const ip of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) assert.equal(isLoopback(ip), true, ip);
});

test("a disabled server neither reads the state file nor returns a password", async () => {
  await withPort(async (port) => {
    let reads = 0;
    const read = async () => {
      reads += 1;
      return JSON.stringify({ port, password: PASSWORD });
    };
    const status = await examDesktopStatus({ NODE_ENV: "production" }, LOCAL, read);
    assert.equal(status.state, "disabled");
    assert.equal(reads, 0);
    assert.equal(JSON.stringify(status).includes(PASSWORD), false);
    assert.equal((await examDesktopStatus({ NODE_ENV: "production", CKNE_LOCAL: "1" }, LOCAL, read)).state, "ready");
  });
});

test("a missing state file means the desktop is down", async () => {
  const status = await examDesktopStatus({ ...dev, CKNE_EXAM_STATE: join(tmpdir(), "ckne-none", "desktop.json") }, LOCAL);
  assert.deepEqual(status, { state: "down", message: "The exam desktop is not running." });
});

test("a malformed state file is down and does not echo its contents", async () => {
  const bad = [
    "",
    "{",
    "null",
    "[]",
    JSON.stringify({ port: 6901 }),
    JSON.stringify({ port: "6901", password: PASSWORD }),
    JSON.stringify({ port: 70_000, password: PASSWORD }),
    JSON.stringify({ port: 6901, password: "short" }),
    JSON.stringify({ port: 6901, password: `${PASSWORD}\n` }),
  ];
  for (const text of bad) {
    const status = await examDesktopStatus(dev, LOCAL, async () => text);
    assert.deepEqual(status, { state: "down", message: "The exam desktop state file is not valid." }, text);
  }
});

test("a closed port is down and does not return the password", async () => {
  let closed = 0;
  await withPort(async (port) => {
    closed = port;
  });
  const status = await examDesktopStatus(dev, LOCAL, async () => JSON.stringify({ port: closed, password: PASSWORD }));
  assert.equal(status.state, "down");
  assert.equal(JSON.stringify(status).includes(PASSWORD), false);
});

test("CKNE_EXAM_STATE points at the file, and an answering port is ready", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ckne-desktop-"));
  try {
    await withPort(async (port) => {
      const path = join(dir, "desktop.json");
      await writeFile(path, JSON.stringify({ port, password: PASSWORD, extra: "ignored" }));
      assert.deepEqual(await examDesktopStatus({ ...dev, CKNE_EXAM_STATE: path }, LOCAL), {
        state: "ready",
        port,
        password: PASSWORD,
      });
    });
  } finally {
    await rm(dir, { recursive: true });
  }
});
