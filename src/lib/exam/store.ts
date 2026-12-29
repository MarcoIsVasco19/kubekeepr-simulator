import { useEffect, useState } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { GradeReport } from "./local/grade";
import type { Shell } from "../sim/model";
import { createShell } from "../sim/seed";

export const EXAM_MS = 120 * 60 * 1000;

export type Line = { stream: "cmd" | "out" | "err"; text: string };

export type Runtime = "sim" | "local";

export type Session = {
  mode: "exam" | "practice";
  runtime: Runtime;
  startedAt: number;
  deadline: number | null;
  endedAt: number | null;
  checkedAt: number | null;
  localReport: GradeReport | null;
  qIndex: number;
  flags: number[];
  notes: string;
  scroll: Line[];
  shell: Shell;
};

export function sessionRuntime(session: Session): Runtime {
  return session.runtime === "local" ? "local" : "sim";
}

type Store = {
  session: Session | null;
  start: (mode: Session["mode"], runtime?: Runtime) => void;
  abandon: () => void;
  update: (recipe: (session: Session) => Session) => void;
};

const memory = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

export const useExam = create<Store>()(
  persist(
    (set) => ({
      session: null,
      start: (mode, runtime = "sim") => {
        const startedAt = Date.now();
        set({
          session: {
            mode,
            runtime,
            startedAt,
            deadline: mode === "exam" ? startedAt + EXAM_MS : null,
            endedAt: null,
            checkedAt: null,
            localReport: null,
            qIndex: 0,
            flags: [],
            notes: "",
            scroll: [
              {
                stream: "out",
                text:
                  runtime === "local"
                    ? "Local clusters. Contexts cluster1 and cluster2. Evidence: local/workspace/opt/course.\nUse Check my cluster to grade the live objects."
                    : "CKNE lab workstation. k is kubectl. Contexts: cluster1, cluster2.\nEvidence for each task is under /opt/course/. Type help.",
              },
            ],
            shell: createShell(),
          },
        });
      },
      abandon: () => set({ session: null }),
      update: (recipe) =>
        set((state) => (state.session ? { session: recipe(state.session) } : state)),
    }),
    {
      // v2: sessions saved before the lab certificate became a real one hold files that fail the TLS task.
      name: "ckne-lab-session-v2",
      storage: createJSONStorage(() => (typeof window === "undefined" ? memory : localStorage)),
    },
  ),
);

export function useHydrated(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const unsub = useExam.persist.onFinishHydration(() => setReady(true));
    if (useExam.persist.hasHydrated()) setReady(true);
    return unsub;
  }, []);
  return ready;
}
