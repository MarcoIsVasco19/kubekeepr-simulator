import type { Runtime } from "./store.ts";

/** The desktop has the evidence at /opt/course, so the hints about local/workspace do not apply there. */
export function taskText(text: string, runtime: Runtime): string {
  if (runtime !== "desktop") return text;
  return text
    .replace(/^(?:# )?Local cluster mode: .*\n?/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export type TextSpan = { text: string; copy: boolean };

const COMMAND = /^(?:kubectl|cat) \S.*$/;
const INLINE_COMMAND = /\((kubectl [^)]+)\)/;
const NAMED = /(?:\bnamed |- name |, name |parentRefs name )([a-z0-9][\w-]*)/;
/** Hyphenated words in the task text that are prose, not names. */
const PROSE = new Set(["multi-homed", "in-cluster", "cluster-scoped", "comma-separated"]);

function isName(word: string): boolean {
  if (word.length < 3 || PROSE.has(word)) return false;
  return (
    /[a-z][A-Z]|[A-Z]{2}[a-z]{2}/.test(word) || // targetPort, HTTPRoute
    /^[a-zA-Z]{2,}\d+$/.test(word) || // cluster1
    (/[\w*][/.:=-][\w/]|^[/:.]+\w/.test(word) && /\w/.test(word)) // shop/api, app=api, 10.0.0.0/8, /healthz
  );
}

function lineSpans(line: string): TextSpan[] {
  if (COMMAND.test(line)) return [{ text: line, copy: true }];
  const command = INLINE_COMMAND.exec(line);
  if (command) {
    const start = command.index + 1;
    return [
      ...lineSpans(line.slice(0, start)),
      { text: command[1], copy: true },
      ...lineSpans(line.slice(start + command[1].length)),
    ];
  }
  const named = NAMED.exec(line)?.[1];
  return line.split(/(\s+)/).flatMap((word) => {
    const [, open, name, close] = /^([("]*)(.*?)([.,;:)"]*)$/.exec(word) ?? ["", "", word, ""];
    if (!isName(name) && name !== named) return [{ text: word, copy: false }];
    return [
      { text: open, copy: false },
      { text: name, copy: true },
      { text: close, copy: false },
    ];
  });
}

/** Split a task into prose and the commands and names worth copying. Joining the spans gives the text back. */
export function copySpans(text: string): TextSpan[] {
  const spans: TextSpan[] = [];
  text.split("\n").forEach((line, index) => {
    if (index > 0) spans.push({ text: "\n", copy: false });
    spans.push(...lineSpans(line));
  });
  return spans.reduce<TextSpan[]>((merged, span) => {
    const last = merged.at(-1);
    if (last && !last.copy && !span.copy) last.text += span.text;
    else if (span.text) merged.push({ ...span });
    return merged;
  }, []);
}
