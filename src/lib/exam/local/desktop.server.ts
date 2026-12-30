import { readFile } from "node:fs/promises";
import { connect } from "node:net";
import { join } from "node:path";
import type { DesktopStatus } from "../desktop.ts";
import { localGradingEnabled } from "./live-grade.ts";

const PROBE_TIMEOUT_MS = 2_000;

type DesktopEnv = { NODE_ENV?: string; CKNE_LOCAL?: string; CKNE_EXAM_STATE?: string };

function parseState(text: string): { port: number; password: string } | null {
  try {
    const { port, password } = JSON.parse(text) as { port?: unknown; password?: unknown };
    if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65_535) return null;
    if (typeof password !== "string" || !/^[A-Za-z0-9]{8}$/.test(password)) return null;
    return { port, password };
  } catch {
    return null;
  }
}

function answers(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: "127.0.0.1", port });
    const finish = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(PROBE_TIMEOUT_MS, () => finish(false));
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });
}

export function isLoopback(ip: string | undefined): boolean {
  return ip !== undefined && /^(?:::ffff:)?127\.|^::1$/.test(ip);
}

export async function examDesktopStatus(
  env: DesktopEnv,
  clientIp: string | undefined,
  read: (path: string) => Promise<string> = (path) => readFile(path, "utf8"),
): Promise<DesktopStatus> {
  if (!localGradingEnabled(env) || !isLoopback(clientIp)) {
    return {
      state: "disabled",
      message: "The exam desktop only works in a browser on the computer that runs the lab.",
    };
  }
  let text: string;
  try {
    text = await read(env.CKNE_EXAM_STATE || join(process.cwd(), "local", "exam", "desktop.json"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { state: "down", message: "The exam desktop is not running." };
    }
    return { state: "down", message: "The exam desktop state file could not be read." };
  }
  const state = parseState(text);
  if (!state) return { state: "down", message: "The exam desktop state file is not valid." };
  if (!(await answers(state.port))) {
    return { state: "down", message: `The exam desktop is not answering on port ${state.port}.` };
  }
  return { state: "ready", ...state };
}
