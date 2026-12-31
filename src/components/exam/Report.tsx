import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { BookOpen, StickyNote, TerminalSquare } from "lucide-react";
import { DOMAINS, questions, type Check } from "@/lib/exam/questions";
import { PASS_MARK, domainEarned, earned, roundScore } from "@/lib/exam/score";
import { isLive, sessionRuntime } from "@/lib/exam/session-state";
import { useExam, type Session } from "@/lib/exam/store";
import { taskText } from "@/lib/exam/task-text";

export function Report({ session, grades, score }: { session: Session; grades: Check[][]; score: number }) {
  const update = useExam((state) => state.update);
  const abandon = useExam((state) => state.abandon);
  const runtime = sessionRuntime(session);
  const passed = score >= PASS_MARK;
  const [open, setOpen] = useState<number | null>(session.qIndex);
  return (
    <div className="min-h-screen bg-paper text-ink">
      <header className="bg-steel px-4 py-3 text-chrome-fg">
        <p className="font-mono text-sm">KubeKeepr · {session.mode === "exam" ? "exam" : "practice"} report</p>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-8">
        <p className="font-mono text-xs tracking-widest text-muted">SCORE</p>
        <p className="mt-2 font-mono text-6xl font-medium tracking-tight">
          {score}
          <span className="text-2xl text-muted">/100</span>
        </p>
        <p className={`mt-3 inline-block px-2 py-1 text-sm font-semibold ${passed ? "bg-ok text-ok-ink" : "bg-signal text-signal-ink"}`}>
          {passed ? "Pass mark reached" : "Below the 66 pass mark"}
        </p>
        <div className="mt-8 space-y-3">
          {DOMAINS.map((domain) => {
            const got = domainEarned(grades, domain.id);
            return (
              <div key={domain.id}>
                <div className="flex justify-between text-sm">
                  <span>{domain.name}</span>
                  <span className="font-mono">
                    {roundScore(got)}/{domain.weight}
                  </span>
                </div>
                <div className="mt-1 h-2 bg-paper-2">
                  <div className="h-full bg-steel" style={{ width: `${Math.min(100, (got / domain.weight) * 100)}%` }} />
                </div>
              </div>
            );
          })}
        </div>

        <ol className="mt-10 divide-y divide-rule border-y border-rule">
          {questions.map((question, index) => {
            const checks = grades[index] ?? [];
            const points = roundScore(earned(question, checks));
            const expanded = open === index;
            return (
              <li key={question.id}>
                <button
                  type="button"
                  className="flex w-full items-baseline gap-3 py-3 text-left"
                  onClick={() => setOpen(expanded ? null : index)}
                >
                  <span className="w-6 font-mono text-sm text-muted">{question.n}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{question.title}</span>
                    <span className="text-xs text-muted">{question.weight}% · {points} pts</span>
                  </span>
                </button>
                {expanded && (
                  <div className="pb-4 pl-9">
                    <ul className="space-y-1 text-sm">
                      {checks.map((check) => (
                        <li key={check.label} className={check.ok ? "text-ok" : "text-signal"}>
                          {check.ok ? "Pass" : "Miss"} · {check.label}
                        </li>
                      ))}
                    </ul>
                    <h3 className="mt-4 text-sm font-semibold">Solution</h3>
                    <pre className="mt-2 overflow-x-auto bg-term p-3 font-mono text-xs leading-relaxed text-term-fg">
                      {taskText(question.solution, runtime)}
                    </pre>
                  </div>
                )}
              </li>
            );
          })}
        </ol>

        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          {session.mode === "practice" && (
            <button
              type="button"
              className="border border-steel px-4 py-3 text-sm font-semibold"
              onClick={() => update((state) => ({ ...state, endedAt: null }))}
            >
              Back to the clusters
            </button>
          )}
          <Link to="/" onClick={abandon} className="bg-steel px-4 py-3 text-center text-sm font-semibold text-chrome-fg">
            New attempt
          </Link>
        </div>
        <p className="mt-6 flex flex-wrap gap-4 text-xs text-muted">
          <span className="inline-flex items-center gap-1">
            <TerminalSquare className="size-3" aria-hidden />{" "}
            {isLive(runtime) ? "live clusters graded from object state" : "shell graded from object state"}
          </span>
          <span className="inline-flex items-center gap-1">
            <BookOpen className="size-3" aria-hidden /> solutions are lab write-ups, not an answer key leak
          </span>
          {runtime !== "desktop" && (
            <span className="inline-flex items-center gap-1">
              <StickyNote className="size-3" aria-hidden /> notepad is kept until you start over
            </span>
          )}
        </p>
      </main>
    </div>
  );
}
