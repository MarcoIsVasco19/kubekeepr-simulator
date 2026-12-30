import type { Runtime, Session } from "./store.ts";

/** Sessions saved before a runtime existed, or by a newer version, fall back to the simulator. */
export function sessionRuntime(session: Pick<Session, "runtime">): Runtime {
  return session.runtime === "local" || session.runtime === "desktop" ? session.runtime : "sim";
}

/** Live runtimes are graded by reading cluster1 and cluster2, not the simulated shell. */
export function isLive(runtime: Runtime): boolean {
  return runtime !== "sim";
}

export type SessionPhase = "open" | "grade" | "ended";

/**
 * "grade" means the session is over but has no score yet, so it stays locked until the
 * clusters are read. A report from before the end does not count: work may have continued
 * after it. An ended live session without a report was saved by a version that skipped the read.
 */
export function sessionPhase(
  session: Pick<Session, "runtime" | "deadline" | "endedAt" | "localReport">,
  now: number,
): SessionPhase {
  const live = isLive(sessionRuntime(session));
  if (session.endedAt !== null) return live && !session.localReport ? "grade" : "ended";
  if (session.deadline === null || now < session.deadline) return "open";
  return live ? "grade" : "ended";
}

/** The exam shows whole minutes, rounded up so that 0 means the time is gone. */
export function minutesLeft(ms: number): number {
  return Math.max(0, Math.ceil(ms / 60_000));
}

const WARNINGS = [5, 15, 30] as const;

/** The tightest warning that applies, or null when there is more than 30 minutes left. */
export function timeWarning(ms: number): (typeof WARNINGS)[number] | null {
  return WARNINGS.find((minutes) => ms <= minutes * 60_000) ?? null;
}
