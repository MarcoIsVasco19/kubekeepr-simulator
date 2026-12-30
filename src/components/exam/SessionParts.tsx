import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import type { Check } from "@/lib/exam/questions";
import { isLive, sessionRuntime } from "@/lib/exam/session-state";
import { useExam, type Session } from "@/lib/exam/store";
import type { Grading } from "./useGrading";

export function TaskChecks({ checks, children }: { checks: Check[]; children?: ReactNode }) {
  return (
    <div className="mt-6 border border-rule bg-paper-2 p-3">
      <p className="text-sm font-semibold">This task</p>
      <ul className="mt-2 space-y-1 text-sm">
        {checks.map((check) => (
          <li key={check.label} className={check.ok ? "text-ok" : "text-muted"}>
            {check.ok ? "Pass" : "Open"} · {check.label}
          </li>
        ))}
      </ul>
      {children}
    </div>
  );
}

export function SolutionDetails({ text }: { text: string }) {
  return (
    <details className="mt-4 border border-rule p-3">
      <summary className="cursor-pointer text-sm font-semibold">Show the solution</summary>
      <pre className="mt-3 overflow-x-auto font-mono text-xs leading-relaxed">{text}</pre>
    </details>
  );
}

export function EndDialog({
  session,
  checking,
  onCancel,
  onEnd,
}: {
  session: Session;
  checking: boolean;
  onCancel: () => void;
  onEnd: () => void;
}) {
  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-steel/80 p-4 md:items-center">
      <div className="w-full max-w-md border border-rule bg-paper p-5" role="dialog" aria-modal="true" aria-labelledby="end-title">
        <h2 id="end-title" className="text-xl font-semibold">
          End and score?
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          {isLive(sessionRuntime(session))
            ? "Ending reads cluster1 and cluster2 with kubectl and scores that state. If the clusters cannot be read, you stay on this task."
            : session.mode === "exam"
              ? "The clock stops. Solutions open after you end. You can start a clean attempt from the front page."
              : "You'll get the full report. Practice can jump back into the same clusters afterwards."}
        </p>
        {checking && (
          <p className="mt-3 text-sm" role="status">
            Reading the clusters…
          </p>
        )}
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
          <button type="button" className="px-4 py-3 text-sm disabled:opacity-60" onClick={onCancel} disabled={checking}>
            Keep working
          </button>
          <button
            type="button"
            className="bg-signal px-4 py-3 text-sm font-semibold text-signal-ink disabled:opacity-60"
            onClick={onEnd}
            disabled={checking}
          >
            End and score
          </button>
        </div>
      </div>
    </div>
  );
}

/** The session is over but not scored. It stays locked here until the clusters can be read. */
export function TimeUp({ grading }: { grading: Grading }) {
  const abandon = useExam((state) => state.abandon);
  return (
    <main className="flex h-screen items-center justify-center bg-paper p-4 text-ink">
      <div className="w-full max-w-md border border-rule bg-paper-2 p-5">
        <h1 className="text-xl font-semibold">Time is up</h1>
        {grading.error ? (
          <>
            <p className="mt-3 bg-signal px-3 py-2 text-sm text-signal-ink" role="alert">
              {grading.error}
            </p>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              There is no score yet, because the clusters could not be read. Your work is still in them. Start
              the clusters if they are stopped, then try again.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-4">
              <button
                type="button"
                className="bg-signal px-4 py-3 text-sm font-semibold text-signal-ink"
                onClick={() => void grading.end()}
              >
                Try grading again
              </button>
              <Link to="/" onClick={abandon} className="text-sm font-semibold underline">
                Discard this attempt
              </Link>
            </div>
          </>
        ) : (
          <p className="mt-3 text-sm leading-relaxed text-muted" role="status">
            Reading cluster1 and cluster2 to score them as they are now…
          </p>
        )}
      </div>
    </main>
  );
}
