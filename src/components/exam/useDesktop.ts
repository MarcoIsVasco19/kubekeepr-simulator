import { useEffect, useRef, useState, type RefObject } from "react";
import type RFB from "@novnc/novnc";
import { getExamDesktop, type DesktopStatus } from "@/lib/exam/desktop";

/** "error" means retrying cannot help. "disconnected" is retried automatically. */
export type DesktopState = "connecting" | "connected" | "disconnected" | "error";

const CONNECT_TIMEOUT_MS = 15_000;
const MAX_RETRY_MS = 15_000;

export type Desktop = {
  state: DesktopState;
  message: string | null;
  /** Put text on the desktop's clipboard. False when there is no connection to carry it. */
  copy: (text: string) => boolean;
  reconnect: () => void;
};

/** Keep a VNC session open inside `target` for as long as the component is mounted. */
export function useDesktop(target: RefObject<HTMLDivElement | null>): Desktop {
  const [state, setState] = useState<DesktopState>("connecting");
  const [message, setMessage] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const connected = useRef<RFB | null>(null);

  useEffect(() => {
    let stopped = false;
    let rfb: RFB | null = null;
    let timer: number | undefined;
    let failures = 0;

    function lost(reason: string) {
      setState("disconnected");
      setMessage(reason);
      timer = window.setTimeout(() => void open(), Math.min(1_000 * 2 ** failures, MAX_RETRY_MS));
      failures += 1;
    }

    async function open() {
      setState("connecting");
      // Asked again for every attempt, because exam:reset changes the password.
      let status: DesktopStatus;
      try {
        status = await getExamDesktop();
      } catch {
        status = { state: "down", message: "The lab server is not answering." };
      }
      if (stopped) return;
      if (status.state === "down") return lost(status.message);
      if (status.state === "disabled") {
        setState("error");
        setMessage(status.message);
        return;
      }

      let Client: typeof RFB;
      try {
        // noVNC touches window when it loads, so it cannot be a static import.
        Client = (await import("@novnc/novnc")).default;
      } catch {
        if (stopped) return;
        setState("error");
        setMessage("The desktop viewer could not be loaded. Reload the page.");
        return;
      }
      if (stopped || !target.current) return;

      const session = new Client(target.current, `ws://127.0.0.1:${status.port}/websockify`, {
        credentials: { password: status.password },
      });
      rfb = session;
      session.scaleViewport = true;
      let refused = false;
      timer = window.setTimeout(() => session.disconnect(), CONNECT_TIMEOUT_MS);

      session.addEventListener("connect", () => {
        if (stopped) return;
        window.clearTimeout(timer);
        failures = 0;
        connected.current = session;
        setState("connected");
        setMessage(null);
        session.focus();
      });
      session.addEventListener("securityfailure", () => {
        refused = true;
      });
      session.addEventListener("clipboard", (event) => {
        // Browsers may refuse this without a recent click or focus. The remote clipboard still works.
        void navigator.clipboard?.writeText(event.detail.text).catch(() => {});
      });
      // detail.clean is also true when the server drops the socket, so any disconnect here is a lost one.
      session.addEventListener("disconnect", () => {
        window.clearTimeout(timer);
        if (stopped) return;
        const wasConnected = connected.current === session;
        connected.current = null;
        rfb = null;
        if (refused) lost("The desktop refused the password. It may be restarting.");
        else lost(wasConnected ? "The connection to the desktop was lost." : "The desktop did not accept the connection.");
      });
    }

    void open();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      connected.current = null;
      rfb?.disconnect();
    };
  }, [attempt, target]);

  return {
    state,
    message,
    copy: (text) => {
      if (!connected.current) return false;
      connected.current.clipboardPasteFrom(text);
      return true;
    },
    reconnect: () => setAttempt((n) => n + 1),
  };
}
