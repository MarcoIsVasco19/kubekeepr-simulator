import { createServerFn } from "@tanstack/react-start";
import { getRequestIP } from "@tanstack/react-start/server";

export type DesktopStatus =
  | { state: "disabled"; message: string }
  | { state: "down"; message: string }
  | { state: "ready"; port: number; password: string };

export type OpenDocResult = { ok: true } | { ok: false; error: string };

/**
 * Where the exam desktop is and how to log in to it. Takes no input, and answers this
 * computer only: the dev server also listens on the local network.
 * The password only opens a VNC server published on this computer's loopback address.
 */
export const getExamDesktop = createServerFn({ method: "POST" }).handler(
  async (): Promise<DesktopStatus> => {
    const { examDesktopStatus } = await import("./local/desktop.server.ts");
    return examDesktopStatus(process.env, getRequestIP());
  },
);

/**
 * Open a documentation page in the desktop's Firefox. The only input is the address,
 * and only the addresses linked from the tasks are accepted. Answers this computer only.
 */
export const openExamDoc = createServerFn({ method: "POST" })
  .validator((url: unknown): string => (typeof url === "string" ? url : ""))
  .handler(async ({ data }): Promise<OpenDocResult> => {
    const { openDocOnDesktop } = await import("./local/desktop.server.ts");
    return openDocOnDesktop(process.env, getRequestIP(), data);
  });
