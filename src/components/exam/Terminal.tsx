import { useEffect, useRef, useState } from "react";
import type { EditRequest, Shell } from "@/lib/sim/model";
import { promptFor } from "@/lib/sim/engine";
import type { Line } from "@/lib/exam/store";

export function TerminalPane({
  shell,
  scroll,
  disabled,
  editor,
  onRun,
  onInterrupt,
  onSaveEditor,
  onCancelEditor,
}: {
  shell: Shell;
  scroll: Line[];
  disabled: boolean;
  editor: EditRequest | null;
  onRun: (text: string) => void;
  onInterrupt: () => void;
  onSaveEditor: (text: string) => void;
  onCancelEditor: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const history = useRef<string[]>([]);
  const cursor = useRef(0);
  const [value, setValue] = useState("");
  const [draft, setDraft] = useState("");

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [scroll, shell.heredoc]);

  useEffect(() => {
    setDraft(editor?.content ?? "");
  }, [editor]);

  function submit(text: string) {
    if (disabled) return;
    if (!shell.heredoc && text.trim()) {
      history.current.push(text);
      cursor.current = history.current.length;
    }
    onRun(text);
    setValue("");
  }

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-term text-term-fg">
      <div className="flex items-center justify-between border-b border-steel-2 px-3 py-2 font-mono text-xs text-term-dim">
        <span>context {shell.world.current}</span>
        <span className="min-w-0 truncate pl-3">{shell.world.cwd}</span>
      </div>
      <div
        ref={scroller}
        className="min-h-0 min-w-0 flex-1 overflow-auto px-3 py-3 font-mono text-sm leading-relaxed break-words"
        onClick={() => inputRef.current?.focus()}
      >
        {scroll.map((line, index) => (
          <div
            key={`${index}-${line.stream}`}
            className={
              line.stream === "err"
                ? "whitespace-pre-wrap break-words text-signal"
                : "whitespace-pre-wrap break-words text-term-fg"
            }
          >
            {line.stream === "cmd" ? line.text : line.text}
          </div>
        ))}
        {!disabled && (
          <div className="flex items-start gap-0">
            <span className="shrink-0 text-term-dim">{promptFor(shell)}</span>
            <textarea
              ref={inputRef}
              value={value}
              rows={1}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              aria-label="Command"
              className="min-w-0 flex-1 resize-none bg-transparent font-mono text-sm text-term-fg outline-none"
              onChange={(event) => setValue(event.target.value)}
              onPaste={(event) => {
                const text = event.clipboardData.getData("text");
                if (!text.includes("\n")) return;
                event.preventDefault();
                submit(text.replace(/\s+$/, ""));
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  submit(value);
                  return;
                }
                if (event.key === "c" && event.ctrlKey && event.currentTarget.selectionStart === event.currentTarget.selectionEnd) {
                  event.preventDefault();
                  setValue("");
                  onInterrupt();
                  return;
                }
                if (event.key === "ArrowUp") {
                  event.preventDefault();
                  if (cursor.current === 0) return;
                  cursor.current -= 1;
                  setValue(history.current[cursor.current] ?? "");
                }
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  if (cursor.current >= history.current.length - 1) {
                    cursor.current = history.current.length;
                    setValue("");
                    return;
                  }
                  cursor.current += 1;
                  setValue(history.current[cursor.current] ?? "");
                }
              }}
            />
          </div>
        )}
        {disabled && <p className="mt-3 text-term-dim">Session ended. The shell is read-only.</p>}
      </div>
      {editor && (
        <div className="absolute inset-0 z-10 flex flex-col bg-term">
          <div className="flex items-center justify-between gap-3 border-b border-steel-2 bg-steel px-3 py-2 text-chrome-fg">
            <p className="truncate font-mono text-sm">{editor.title}</p>
            <div className="flex shrink-0 gap-2">
              <button type="button" className="px-3 py-2 text-sm" onClick={onCancelEditor}>
                Cancel
              </button>
              <button
                type="button"
                className="bg-signal px-3 py-2 text-sm text-signal-ink"
                onClick={() => onSaveEditor(draft)}
              >
                Write
              </button>
            </div>
          </div>
          <textarea
            value={draft}
            spellCheck={false}
            aria-label="Manifest editor"
            className="min-h-0 flex-1 resize-none bg-term p-3 font-mono text-sm leading-relaxed text-term-fg outline-none"
            onChange={(event) => setDraft(event.target.value)}
          />
        </div>
      )}
    </div>
  );
}
