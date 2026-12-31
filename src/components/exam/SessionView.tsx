import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Flag } from "lucide-react";
import { execLine, execScript, interrupt, promptFor, saveEdit, writeEditedFile } from "@/lib/sim/engine";
import type { EditRequest } from "@/lib/sim/model";
import { docs } from "@/lib/exam/docs";
import { DOMAINS, questions } from "@/lib/exam/questions";
import { sessionRuntime } from "@/lib/exam/session-state";
import { useExam, type Line, type Session } from "@/lib/exam/store";
import { EndDialog, SolutionDetails, TaskChecks, TaskHeader } from "./SessionParts";
import { TerminalPane } from "./Terminal";
import type { Grading } from "./useGrading";

type Tab = "task" | "shell" | "docs" | "notes" | "index";

function pushLine(scroll: Line[], line: Line): Line[] {
  return [...scroll, line].slice(-500);
}

function clock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

export function SessionView({ session, grading }: { session: Session; grading: Grading }) {
  const update = useExam((state) => state.update);
  const [tab, setTab] = useState<Tab>("task");
  const [pane, setPane] = useState<"shell" | "docs" | "notes">("shell");
  const [editor, setEditor] = useState<EditRequest | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [docId, setDocId] = useState(docs[0]?.id ?? "shell");
  const [docQuery, setDocQuery] = useState("");

  const question = questions[session.qIndex] ?? questions[0];
  const ended = session.endedAt !== null;
  const locked = ended && session.mode === "exam";
  const isLocal = sessionRuntime(session) === "local";
  const { now, graded, grades, score, checking, error: clusterError } = grading;

  function run(text: string) {
    if (locked) return;
    const current = useExam.getState().session;
    if (!current) return;
    let shell = current.shell;
    const added: Line[] = [];
    let cleared = false;
    let nextEdit: EditRequest | null = null;
    for (const raw of text.split("\n")) {
      if (nextEdit) break;
      added.push({ stream: "cmd", text: `${promptFor(shell)}${raw}` });
      const result = execLine(shell, raw);
      shell = result.shell;
      if (result.clear) {
        cleared = true;
        added.length = 0;
        continue;
      }
      for (const line of result.lines) {
        if (line.text) added.push(line);
      }
      if (result.edit) nextEdit = result.edit;
    }
    update((state) => ({
      ...state,
      shell,
      scroll: (cleared ? added : [...state.scroll, ...added]).slice(-500),
    }));
    if (nextEdit) setEditor(nextEdit);
  }

  function onInterrupt() {
    if (locked) return;
    update((state) => ({
      ...state,
      shell: interrupt(state.shell),
      scroll: pushLine(state.scroll, { stream: "err", text: "^C" }),
    }));
  }

  function saveEditor(text: string) {
    const current = useExam.getState().session;
    if (!current || !editor || locked) return;
    if (editor.mode === "file") {
      update((state) => ({
        ...state,
        shell: writeEditedFile(state.shell, editor.path, text),
        scroll: pushLine(state.scroll, { stream: "out", text: `wrote ${editor.path}` }),
      }));
    } else {
      const result = saveEdit(current.shell, editor.target, editor.title, text);
      update((state) => ({
        ...state,
        shell: result.shell,
        scroll: [...state.scroll, ...(result.lines.filter((line) => line.text) as Line[])].slice(-500),
      }));
      // A rejected edit comes back with its error, so the text is not lost.
      setEditor(result.edit ?? null);
      return;
    }
    setEditor(null);
  }

  async function endSession() {
    await grading.end();
    setConfirm(false);
  }

  function applySolution() {
    if (session.mode !== "practice") return;
    const script = question.solution;
    const current = useExam.getState().session;
    if (!current) return;
    const shell = execScript(current.shell, script);
    update((state) => ({
      ...state,
      shell,
      scroll: pushLine(state.scroll, {
        stream: "out",
        text: `Applied the solution for task ${question.n}. Inspect with kubectl get.`,
      }),
    }));
  }

  const remaining = session.deadline ? session.deadline - now : now - session.startedAt;
  const urgent = session.mode === "exam" && session.deadline !== null && remaining < 5 * 60 * 1000 && !ended;
  const doc = docs.find((page) => page.id === docId) ?? docs[0];
  const filteredDocs = docs.filter((page) => {
    const q = docQuery.trim().toLowerCase();
    if (!q) return true;
    return `${page.title} ${page.group} ${page.body}`.toLowerCase().includes(q);
  });

  const checks = grades[question.n - 1] ?? [];

  return (
    <div className="flex h-screen min-w-0 flex-col overflow-hidden bg-paper text-ink">
      <header className="flex items-center gap-3 bg-steel px-3 py-2 text-chrome-fg">
        <Link to="/" className="hidden font-mono text-sm sm:inline">
          KubeKeepr
        </Link>
        <p className="font-mono text-xs uppercase tracking-wider text-term-dim">
          {session.mode === "exam" ? "Exam" : "Practice"}
          {isLocal ? " · local" : ""}
        </p>
        <p className="min-w-0 flex-1 truncate text-sm">
          {question.n}. {question.title}
          <span className="text-term-dim"> · {question.weight}%</span>
        </p>
        {session.mode === "practice" && graded && (
          <p className="hidden font-mono text-sm text-term-dim md:block">{score}/100</p>
        )}
        {isLocal && (
          <button
            type="button"
            className="hidden border border-chrome-fg px-3 py-2 text-sm font-semibold md:inline-block"
            onClick={() => void grading.check()}
            disabled={checking}
          >
            {checking ? "Checking…" : "Check my cluster"}
          </button>
        )}
        <p
          className={`font-mono text-sm tabular-nums ${urgent ? "text-signal" : "text-chrome-fg"}`}
          aria-live="polite"
        >
          {session.mode === "exam" ? clock(remaining) : `+${clock(remaining)}`}
        </p>
        <button type="button" className="bg-signal px-3 py-2 text-sm font-semibold text-signal-ink" onClick={() => setConfirm(true)}>
          End
        </button>
      </header>
      {isLocal && clusterError && (
        <p className="bg-signal px-3 py-2 text-sm text-signal-ink" role="alert">
          {clusterError}
        </p>
      )}

      <div className={`grid min-h-0 min-w-0 flex-1 md:grid-cols-[3.25rem_minmax(0,0.9fr)_minmax(0,1.15fr)] ${tab === "index" ? "hidden md:grid" : ""}`}>
        <nav className="hidden flex-col gap-1 overflow-y-auto border-r border-rule bg-paper-2 p-1 md:flex" aria-label="Tasks">
          {questions.map((item, index) => {
            const active = index === session.qIndex;
            const flagged = session.flags.includes(item.n);
            const done = graded && session.mode === "practice" && grades[index].every((check) => check.ok);
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => update((state) => ({ ...state, qIndex: index }))}
                className={`relative h-9 font-mono text-xs ${active ? "bg-steel text-chrome-fg" : "text-ink"}`}
              >
                {item.n}
                {flagged && <span className="absolute right-1 top-1 h-1.5 w-1.5 bg-signal" />}
                {done && <span className="absolute bottom-1 left-1 h-1.5 w-1.5 bg-ok" />}
              </button>
            );
          })}
        </nav>

        <section className={`${tab === "task" ? "flex" : "hidden"} min-h-0 min-w-0 flex-col border-r border-rule md:flex`}>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-5">
            <p className="font-mono text-xs tracking-wide text-signal">
              {DOMAINS.find((domain) => domain.id === question.domain)?.name} · {question.weight}%
            </p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight">{question.title}</h1>
            <TaskHeader question={question}>
              <span className="font-mono text-[0.8125rem]">{question.context}</span>
            </TaskHeader>
            <p className="mt-4 whitespace-pre-wrap text-sm leading-relaxed">{question.prompt}</p>
            {session.mode === "practice" && graded && (
              <TaskChecks checks={checks}>
                {!isLocal && (
                  <button type="button" className="mt-3 text-sm font-semibold text-signal underline" onClick={applySolution}>
                    Apply the solution
                  </button>
                )}
              </TaskChecks>
            )}
            {isLocal && (
              <button
                type="button"
                className="mt-6 bg-signal px-4 py-3 text-sm font-semibold text-signal-ink md:hidden"
                onClick={() => void grading.check()}
                disabled={checking}
              >
                {checking ? "Checking…" : "Check my cluster"}
              </button>
            )}
            {session.mode === "practice" && isLocal && !graded && (
              <p className="mt-4 text-sm leading-relaxed text-muted">
                Check my cluster grades the live contexts. The browser shell is not connected in this mode.
              </p>
            )}
            {session.mode === "practice" && isLocal && <SolutionDetails text={question.solution} />}
          </div>
          <div className="flex items-center gap-2 border-t border-rule px-3 py-2">
            <button
              type="button"
              className="inline-flex items-center gap-1 px-2 py-2 text-sm"
              onClick={() => update((state) => ({ ...state, qIndex: Math.max(0, state.qIndex - 1) }))}
            >
              <ChevronLeft className="size-4" aria-hidden /> Prev
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-1 px-2 py-2 text-sm"
              onClick={() =>
                update((state) => ({ ...state, qIndex: Math.min(questions.length - 1, state.qIndex + 1) }))
              }
            >
              Next <ChevronRight className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              className="ml-auto inline-flex items-center gap-2 px-2 py-2 text-sm"
              onClick={() =>
                update((state) => ({
                  ...state,
                  flags: state.flags.includes(question.n)
                    ? state.flags.filter((n) => n !== question.n)
                    : [...state.flags, question.n],
                }))
              }
            >
              <Flag className={`size-4 ${session.flags.includes(question.n) ? "fill-signal text-signal" : ""}`} aria-hidden />
              {session.flags.includes(question.n) ? "Flagged" : "Flag"}
            </button>
          </div>
        </section>

        <section className={`${tab === "shell" || tab === "docs" || tab === "notes" ? "flex" : "hidden"} min-h-0 min-w-0 flex-col md:flex`}>
          <div className="hidden gap-1 border-b border-rule bg-paper-2 px-2 py-1 md:flex">
            <PaneTab active={pane === "shell"} onClick={() => setPane("shell")} label="Shell" />
            <PaneTab active={pane === "docs"} onClick={() => setPane("docs")} label="Docs" />
            <PaneTab active={pane === "notes"} onClick={() => setPane("notes")} label="Notepad" />
          </div>
          <Workspace
            pane={pane}
            session={session}
            editor={editor}
            locked={locked}
            doc={doc}
            docs={filteredDocs}
            docQuery={docQuery}
            onDocQuery={setDocQuery}
            onDoc={setDocId}
            onRun={run}
            onInterrupt={onInterrupt}
            onSaveEditor={saveEditor}
            onCancelEditor={() => setEditor(null)}
            onNotes={(notes) => update((state) => ({ ...state, notes }))}
            isLocal={isLocal}
            checking={checking}
            clusterError={clusterError}
            checkedAt={session.checkedAt}
            onCheck={() => void grading.check()}
          />
        </section>
      </div>

      {tab === "index" && (
        <div className="min-h-0 flex-1 overflow-y-auto md:hidden">
          {questions.map((item, index) => (
            <button
              key={item.id}
              type="button"
              className="flex w-full items-center gap-3 border-b border-rule px-4 py-3 text-left"
              onClick={() => {
                update((state) => ({ ...state, qIndex: index }));
                setTab("task");
              }}
            >
              <span className="w-6 font-mono text-sm">{item.n}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate">{item.title}</span>
                <span className="text-xs text-muted">{item.weight}%</span>
              </span>
              {session.flags.includes(item.n) && <Flag className="size-4 text-signal" aria-hidden />}
            </button>
          ))}
        </div>
      )}

      <nav className="grid grid-cols-5 border-t border-rule bg-paper-2 md:hidden" aria-label="Session">
        <MobileTab label="Task" active={tab === "task"} onClick={() => setTab("task")} />
        <MobileTab
          label="Shell"
          active={tab === "shell"}
          onClick={() => {
            setTab("shell");
            setPane("shell");
          }}
        />
        <MobileTab
          label="Docs"
          active={tab === "docs"}
          onClick={() => {
            setTab("docs");
            setPane("docs");
          }}
        />
        <MobileTab
          label="Notes"
          active={tab === "notes"}
          onClick={() => {
            setTab("notes");
            setPane("notes");
          }}
        />
        <MobileTab label="All" active={tab === "index"} onClick={() => setTab("index")} />
      </nav>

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

function Workspace({
  pane,
  session,
  editor,
  locked,
  doc,
  docs: pages,
  docQuery,
  onDocQuery,
  onDoc,
  onRun,
  onInterrupt,
  onSaveEditor,
  onCancelEditor,
  onNotes,
  isLocal,
  checking,
  clusterError,
  checkedAt,
  onCheck,
}: {
  pane: "shell" | "docs" | "notes";
  session: Session;
  editor: EditRequest | null;
  locked: boolean;
  doc: (typeof docs)[number];
  docs: typeof docs;
  docQuery: string;
  onDocQuery: (value: string) => void;
  onDoc: (id: string) => void;
  onRun: (text: string) => void;
  onInterrupt: () => void;
  onSaveEditor: (text: string) => void;
  onCancelEditor: () => void;
  onNotes: (notes: string) => void;
  isLocal: boolean;
  checking: boolean;
  clusterError: string | null;
  checkedAt: number | null;
  onCheck: () => void;
}) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {pane === "shell" && isLocal && (
        <LocalClusterPane checking={checking} error={clusterError} checkedAt={checkedAt} onCheck={onCheck} />
      )}
      {pane === "shell" && !isLocal && (
        <TerminalPane
          shell={session.shell}
          scroll={session.scroll}
          disabled={locked}
          editor={editor}
          onRun={onRun}
          onInterrupt={onInterrupt}
          onSaveEditor={onSaveEditor}
          onCancelEditor={onCancelEditor}
        />
      )}
      {pane === "docs" && (
        <div className="grid min-h-0 flex-1 md:grid-cols-[14rem_minmax(0,1fr)]">
          <div className="min-h-0 overflow-y-auto border-b border-rule md:border-r md:border-b-0">
            <label className="block border-b border-rule p-2">
              <span className="sr-only">Search docs</span>
              <input
                value={docQuery}
                onChange={(event) => onDocQuery(event.target.value)}
                placeholder="Search reference"
                className="w-full border border-rule bg-paper px-2 py-2 text-sm"
              />
            </label>
            {pages.map((page) => (
              <button
                key={page.id}
                type="button"
                onClick={() => onDoc(page.id)}
                className={`block w-full px-3 py-3 text-left text-sm ${page.id === doc.id ? "bg-steel text-chrome-fg" : ""}`}
              >
                <span className="block text-xs opacity-70">{page.group}</span>
                {page.title}
              </button>
            ))}
          </div>
          <article className="min-h-0 overflow-y-auto px-4 py-4">
            <p className="font-mono text-xs text-muted">{doc.group}</p>
            <h2 className="mt-1 text-xl font-semibold">{doc.title}</h2>
            <DocBody body={doc.body} />
          </article>
        </div>
      )}
      {pane === "notes" && (
        <label className="flex min-h-0 flex-1 flex-col">
          <span className="sr-only">Notepad</span>
          <textarea
            value={session.notes}
            onChange={(event) => onNotes(event.target.value)}
            placeholder="Scratch numbers, task ids, commands to revisit."
            className="min-h-0 flex-1 resize-none bg-paper p-4 font-mono text-sm leading-relaxed outline-none"
          />
        </label>
      )}
    </div>
  );
}

function LocalClusterPane({
  checking,
  error,
  checkedAt,
  onCheck,
}: {
  checking: boolean;
  error: string | null;
  checkedAt: number | null;
  onCheck: () => void;
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
      <h2 className="text-lg font-semibold">Your terminal, these contexts</h2>
      <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
        kubectl talks to contexts <span className="font-mono text-ink">cluster1</span> and{" "}
        <span className="font-mono text-ink">cluster2</span>. This page only runs a fixed set of read-only kubectl
        gets when you check the cluster.
      </p>
      <pre className="mt-4 overflow-x-auto bg-term p-3 font-mono text-xs leading-relaxed text-term-fg">{`kubectl config use-context cluster1
kubectl get ciliumnode -L ckne.lab/node
# evidence, including the TLS material
ls local/workspace/opt/course
kubectl -n edge create secret tls shop-tls \\
  --cert=local/workspace/opt/course/18/tls.crt \\
  --key=local/workspace/opt/course/18/tls.key`}</pre>
      <button
        type="button"
        className="mt-4 bg-signal px-4 py-3 text-sm font-semibold text-signal-ink"
        onClick={onCheck}
        disabled={checking}
      >
        {checking ? "Checking…" : "Check my cluster"}
      </button>
      {typeof checkedAt === "number" && (
        <p className="mt-3 text-sm text-muted">Last read {new Date(checkedAt).toLocaleTimeString()}.</p>
      )}
      {error && <p className="mt-3 text-sm text-signal">{error}</p>}
    </div>
  );
}

function DocBody({ body }: { body: string }) {
  const parts = body.split("```");
  return (
    <div className="mt-4 space-y-3 text-sm leading-relaxed">
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <pre key={index} className="overflow-x-auto bg-term p-3 font-mono text-xs leading-relaxed text-term-fg">
            {part.replace(/^\w+\n/, "")}
          </pre>
        ) : (
          <p key={index} className="whitespace-pre-wrap">
            {part.trim()}
          </p>
        ),
      )}
    </div>
  );
}

function PaneTab({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} className={`px-3 py-2 text-sm ${active ? "bg-paper font-semibold" : "text-muted"}`}>
      {label}
    </button>
  );
}

function MobileTab({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={`py-3 text-xs font-medium ${active ? "text-signal" : "text-muted"}`}>
      {label}
    </button>
  );
}
