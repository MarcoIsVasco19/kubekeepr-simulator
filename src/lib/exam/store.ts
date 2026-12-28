import { useEffect, useState } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { Shell } from "../sim/model";
import { createShell } from "../sim/seed";

export const EXAM_MS = 120 * 60 * 1000;

export type Line = { stream: "cmd" | "out" | "err"; text: string };

export type Session = {
  mode: "exam" | "practice";
  startedAt: number;
  deadline: number | null;
  endedAt: number | null;
  qIndex: number;
  flags: number[];
  notes: string;
  scroll: Line[];
  shell: Shell;
};

type Store = {
  session: Session | null;
  start: (mode: Session["mode"]) => void;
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
      start: (mode) => {
        const startedAt = Date.now();
        set({
          session: {
            mode,
            startedAt,
            deadline: mode === "exam" ? startedAt + EXAM_MS : null,
            endedAt: null,
            qIndex: 0,
            flags: [],
            notes: "",
            scroll: [
              {
                stream: "out",
                text: "CKNE lab workstation. k is kubectl. Contexts: cluster1, cluster2.\nEvidence for each task is under /opt/course/. Type help.",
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
      name: "ckne-lab-session-v1",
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
