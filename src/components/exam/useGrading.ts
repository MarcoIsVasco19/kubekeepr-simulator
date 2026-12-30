import { useEffect, useMemo, useRef, useState } from "react";
import { gradeLocalClusters } from "@/lib/exam/grade-local";
import type { GradeReport } from "@/lib/exam/local/grade";
import { questions, type Check } from "@/lib/exam/questions";
import { roundScore, totalEarned } from "@/lib/exam/score";
import { isLive, sessionPhase, sessionRuntime, type SessionPhase } from "@/lib/exam/session-state";
import { useExam, type Session } from "@/lib/exam/store";

export type Grading = {
  now: number;
  phase: SessionPhase;
  /** False for a live session that has not been read yet, when there is no score to show. */
  graded: boolean;
  grades: Check[][];
  score: number;
  checking: boolean;
  error: string | null;
  check: () => Promise<void>;
  end: () => Promise<void>;
};

/** The clock, the score, and the end of a session, for every runtime. */
export function useGrading(session: Session): Grading {
  const update = useExam((state) => state.update);
  const [now, setNow] = useState(() => Date.now());
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const checkRun = useRef<Promise<void> | null>(null);
  const endRun = useRef<Promise<void> | null>(null);

  const live = isLive(sessionRuntime(session));
  const phase = sessionPhase(session, now);
  const { startedAt, localReport, shell } = session;

  const grades = useMemo(() => {
    if (!live) return questions.map((item) => item.grade(shell));
    const byId = new Map(localReport?.tasks.map((task) => [task.id, task.checks]) ?? []);
    return questions.map((item) => byId.get(item.id) ?? []);
  }, [live, localReport, shell]);

  async function read(): Promise<GradeReport | null> {
    setChecking(true);
    setError(null);
    try {
      const result = await gradeLocalClusters();
      if (result.ok) return result.report;
      setError(result.error || "Could not read the local clusters");
    } catch {
      setError("Could not read the local clusters. The lab server is not answering.");
    } finally {
      setChecking(false);
    }
    return null;
  }

  async function runCheck() {
    const report = await read();
    if (!report) return;
    update((state) =>
      state.startedAt === startedAt && state.endedAt === null
        ? { ...state, checkedAt: Date.now(), localReport: report }
        : state,
    );
  }

  async function runEnd() {
    // An earlier check may predate the last edit, so it never becomes the final score.
    await checkRun.current;
    const report = live ? await read() : null;
    if (live && !report) return;
    const stamped = Date.now();
    update((state) => {
      // The read takes seconds, and a new attempt may have started meanwhile.
      if (state.startedAt !== startedAt) return state;
      const ended = { ...state, endedAt: state.endedAt ?? stamped };
      return report ? { ...ended, checkedAt: stamped, localReport: report } : ended;
    });
  }

  function once(slot: typeof endRun, run: () => Promise<void>): Promise<void> {
    slot.current ??= run().finally(() => {
      slot.current = null;
    });
    return slot.current;
  }

  const check = () => once(checkRun, runCheck);
  const end = () => once(endRun, runEnd);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Runs once when the time is up. After a failed read the user retries by hand.
  const finish = phase === "grade" || (phase === "ended" && session.endedAt === null);
  useEffect(() => {
    if (finish) void end();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finish]);

  return {
    now,
    phase,
    graded: !live || localReport !== null,
    grades,
    score: roundScore(totalEarned(grades)),
    checking,
    error,
    check,
    end,
  };
}
