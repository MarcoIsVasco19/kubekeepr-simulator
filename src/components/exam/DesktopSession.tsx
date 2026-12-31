import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Copy, Flag, Maximize, RotateCw } from "lucide-react";
import { Group, Panel, Separator, useDefaultLayout } from "react-resizable-panels";
import { openExamDoc } from "@/lib/exam/desktop";
import { DOMAINS, questions } from "@/lib/exam/questions";
import { minutesLeft, timeWarning } from "@/lib/exam/session-state";
import { useExam, type Session } from "@/lib/exam/store";
import { copySpans, taskText } from "@/lib/exam/task-text";
import { EndDialog, SolutionDetails, TaskChecks, TaskHeader } from "./SessionParts";
import { useDesktop, type Desktop } from "./useDesktop";
import type { Grading } from "./useGrading";
import { useWideScreen } from "./useWideScreen";

const HOST_COMMAND = "ssh ckne1";

const STATE_LABEL = {
  connecting: "Connecting…",
  connected: "Connected",
  disconnected: "Disconnected, retrying",
  error: "Not available",
} as const;

export function DesktopSession({ session, grading }: { session: Session; grading: Grading }) {
  const update = useExam((state) => state.update);
  const screen = useRef<HTMLDivElement>(null);
  const desktop = useDesktop(screen);
  const wide = useWideScreen();
  const layout = useDefaultLayout({ id: "ckne-exam-desktop", panelIds: ["task", "desktop"] });
  const [confirm, setConfirm] = useState(false);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const { now, checking, error } = grading;

  const question = questions[session.qIndex] ?? questions[0];
  const exam = session.mode === "exam";
  const flagged = session.flags.includes(question.n);
  const remaining = session.deadline === null ? null : session.deadline - now;
  const warning = remaining === null ? null : timeWarning(remaining);

  function goTo(index: number) {
    update((state) => ({ ...state, qIndex: Math.min(questions.length - 1, Math.max(0, index)) }));
  }

  function toggleFlag() {
    update((state) => ({
      ...state,
      flags: state.flags.includes(question.n)
        ? state.flags.filter((n) => n !== question.n)
        : [...state.flags, question.n],
    }));
  }

  async function endSession() {
    await grading.end();
    setConfirm(false);
  }

  return (
    <div className="flex h-screen min-w-0 flex-col overflow-hidden bg-paper text-ink">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 bg-steel px-3 py-2 text-chrome-fg">
        <Link to="/" className="hidden font-mono text-sm md:inline">
          KubeKeepr
        </Link>
        <p className="mr-auto font-mono text-xs uppercase tracking-wider text-term-dim lg:mr-0">{exam ? "Exam" : "Practice"}</p>
        <nav className="order-last flex w-full min-w-0 items-center gap-1 lg:order-none lg:w-auto lg:flex-1" aria-label="Tasks">
          <button
            type="button"
            className="p-2 disabled:opacity-40"
            aria-label="Previous task"
            disabled={session.qIndex === 0}
            onClick={() => goTo(session.qIndex - 1)}
          >
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <select
            aria-label="Go to task"
            className="min-w-0 max-w-sm flex-1 border border-steel-2 bg-chrome px-2 py-2 text-sm text-chrome-fg"
            value={session.qIndex}
            onChange={(event) => goTo(Number(event.target.value))}
          >
            {questions.map((item, index) => (
              <option key={item.id} value={index}>
                Task {item.n} of {questions.length}
                {session.flags.includes(item.n) ? " (flagged)" : ""} · {item.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="inline-flex items-center gap-1 px-2 py-2 text-sm disabled:opacity-40"
            disabled={session.qIndex === questions.length - 1}
            onClick={() => goTo(session.qIndex + 1)}
          >
            Next <ChevronRight className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-2 px-2 py-2 text-sm"
            aria-pressed={flagged}
            onClick={toggleFlag}
          >
            <Flag className={`size-4 ${flagged ? "fill-signal text-signal" : ""}`} aria-hidden />
            {flagged ? "Flagged" : "Flag"}
          </button>
        </nav>
        {!exam && (
          <>
            {grading.graded && <p className="hidden font-mono text-sm text-term-dim sm:block">{grading.score}/100</p>}
            <button
              type="button"
              className="border border-chrome-fg px-3 py-2 text-sm font-semibold"
              onClick={() => void grading.check()}
              disabled={checking}
            >
              {checking ? "Checking…" : "Check my cluster"}
            </button>
          </>
        )}
        <p
          className={`font-mono text-sm tabular-nums ${warning === 5 ? "bg-signal px-2 py-1 text-signal-ink" : ""}`}
        >
          {remaining === null ? `+${Math.floor((now - session.startedAt) / 60_000)} min` : `${minutesLeft(remaining)} min left`}
        </p>
        <button
          type="button"
          className="bg-signal px-3 py-2 text-sm font-semibold text-signal-ink"
          onClick={() => setConfirm(true)}
        >
          End
        </button>
      </header>
      {error && (
        <p className="bg-signal px-3 py-2 text-sm text-signal-ink" role="alert">
          {error}
        </p>
      )}
      {!wide && (
        <p className="border-b border-rule bg-paper-2 px-4 py-3 text-sm leading-relaxed">
          The exam desktop needs a window at least 900 pixels wide. Make this one wider or open it on a larger
          screen.{" "}
          <Link to="/" className="font-semibold text-signal underline">
            Use the browser simulator instead
          </Link>
        </p>
      )}

      <Group
        className="min-h-0 flex-1"
        orientation={wide ? "horizontal" : "vertical"}
        defaultLayout={layout.defaultLayout}
        onLayoutChanged={layout.onLayoutChanged}
      >
        <Panel id="task" defaultSize="32" minSize="20" maxSize="60" className="flex min-h-0 flex-col">
          {warning !== null && warning !== dismissed && (
            <div className="flex items-center gap-4 bg-signal px-4 py-3 text-sm font-semibold text-signal-ink" role="status">
              <span className="mr-auto">Less than {warning} minutes left</span>
              <button type="button" className="underline" onClick={() => setDismissed(warning)}>
                Dismiss
              </button>
            </div>
          )}
          <TaskPanel key={question.id} session={session} grading={grading} desktop={desktop} />
        </Panel>
        <Separator className="flex items-center justify-center bg-rule outline-none data-[separator=active]:bg-signal data-[separator=hover]:bg-steel-2 data-[separator=focus]:bg-signal aria-[orientation=horizontal]:h-1.5 aria-[orientation=vertical]:w-1.5" />
        <Panel id="desktop" minSize="40" className="flex min-h-0 flex-col bg-term">
          <DesktopBar desktop={desktop} />
          <div className="relative min-h-0 flex-1">
            <div ref={screen} className="h-full w-full overflow-hidden" data-testid="exam-desktop" data-state={desktop.state} />
            {desktop.state !== "connected" && (
              <div className="absolute inset-0 flex items-center justify-center bg-term/90 p-6 text-term-fg">
                <div className="max-w-md text-sm leading-relaxed">
                  <p className="text-lg font-semibold">{STATE_LABEL[desktop.state]}</p>
                  {desktop.message && <p className="mt-2">{desktop.message}</p>}
                  {desktop.state !== "error" && desktop.message && (
                    <p className="mt-2 text-term-dim">
                      If it stays down, run <code className="font-mono text-term-fg">npm run exam:up</code> in the
                      lab folder. That keeps your work in the clusters. The clock keeps running.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        </Panel>
      </Group>

      {confirm && (
        <EndDialog
          session={session}
          checking={checking}
          onCancel={() => setConfirm(false)}
          onEnd={() => void endSession()}
        />
      )}
    </div>
  );
}

function DesktopBar({ desktop }: { desktop: Desktop }) {
  async function toggleFullScreen() {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    await document.documentElement.requestFullscreen();
    // Without this, Esc in vim leaves full screen instead of reaching the desktop. Chromium only.
    const { keyboard } = navigator as Navigator & { keyboard?: { lock?: () => Promise<void> } };
    await keyboard?.lock?.();
  }

  return (
    <div className="flex items-center gap-1 border-b border-steel-2 bg-chrome px-3 text-xs text-chrome-fg">
      <p className="mr-auto flex items-center gap-2 py-2" role="status">
        <span
          className={`size-2 ${desktop.state === "connected" ? "bg-term-dim" : "bg-signal"}`}
          aria-hidden
        />
        Desktop: {STATE_LABEL[desktop.state]}
      </p>
      <button type="button" className="inline-flex items-center gap-1 px-2 py-2" onClick={desktop.reconnect}>
        <RotateCw className="size-3" aria-hidden /> Reconnect
      </button>
      <button
        type="button"
        className="inline-flex items-center gap-1 px-2 py-2"
        onClick={() => void toggleFullScreen().catch(() => {})}
      >
        <Maximize className="size-3" aria-hidden /> Full screen
      </button>
    </div>
  );
}

function TaskPanel({ session, grading, desktop }: { session: Session; grading: Grading; desktop: Desktop }) {
  const question = questions[session.qIndex] ?? questions[0];
  const practice = session.mode === "practice";
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!note) return;
    const id = window.setTimeout(() => setNote(null), 4_000);
    return () => window.clearTimeout(id);
  }, [note]);

  async function copy(text: string) {
    const remote = desktop.copy(text);
    const local = await (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(
      () => true,
      () => false,
    );
    if (remote) setNote(`Copied to the desktop${local ? " and this computer" : ""}: ${text}`);
    else if (local) setNote(`The desktop is not connected. Copied to this computer only: ${text}`);
    else setNote("Could not copy. The desktop is not connected.");
  }

  async function openDoc(url: string) {
    setNote("Opening the page in Firefox on the desktop…");
    const result = await openExamDoc({ data: url }).catch(() => ({
      ok: false as const,
      error: "The lab server is not answering.",
    }));
    if (result.ok) setNote(`Opened in Firefox on the desktop: ${url}`);
    else if (desktop.copy(url)) setNote(`${result.error} The address is on the desktop's clipboard: ${url}`);
    else setNote(result.error);
  }

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <p className="font-mono text-xs tracking-wide text-signal">
          {DOMAINS.find((domain) => domain.id === question.domain)?.name} · {question.weight}%
        </p>
        <h1 className="mt-2 text-xl font-semibold tracking-tight">{question.title}</h1>
        <TaskHeader question={question} onOpen={(url) => void openDoc(url)}>
          <button
            type="button"
            title="Copy"
            className="inline-flex items-center gap-2 bg-steel px-2 py-1 font-mono text-[0.8125rem] text-chrome-fg"
            onClick={() => void copy(HOST_COMMAND)}
          >
            {HOST_COMMAND} <Copy className="size-3" aria-hidden />
          </button>
        </TaskHeader>
        <p className="mt-4 text-sm leading-relaxed break-words whitespace-pre-wrap">
          {copySpans(taskText(question.prompt, "desktop")).map((span, index) =>
            span.copy ? (
              <button
                key={index}
                type="button"
                title="Copy"
                className="inline bg-paper-2 px-1 text-left font-mono text-[0.8125rem] break-all whitespace-pre-wrap hover:bg-steel hover:text-chrome-fg"
                onClick={() => void copy(span.text)}
              >
                {span.text}
              </button>
            ) : (
              span.text
            ),
          )}
        </p>
        {practice && (
          <>
            {grading.graded ? (
              <TaskChecks checks={grading.grades[session.qIndex] ?? []} />
            ) : (
              <p className="mt-6 text-sm leading-relaxed text-muted">
                Check my cluster reads the live clusters and shows which parts of this task pass.
              </p>
            )}
            <SolutionDetails text={taskText(question.solution, "desktop")} />
          </>
        )}
      </div>
      <p className="border-t border-rule bg-paper-2 px-4 py-2 text-xs leading-relaxed break-words" role="status">
        {note ?? "Click a highlighted name or command to copy it. Paste in the terminal with Ctrl+Shift+V."}
      </p>
    </>
  );
}
