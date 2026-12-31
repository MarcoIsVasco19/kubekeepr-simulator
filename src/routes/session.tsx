import { createFileRoute, Link } from "@tanstack/react-router";
import { DesktopSession } from "@/components/exam/DesktopSession";
import { Report } from "@/components/exam/Report";
import { TimeUp } from "@/components/exam/SessionParts";
import { SessionView } from "@/components/exam/SessionView";
import { useGrading } from "@/components/exam/useGrading";
import { sessionRuntime } from "@/lib/exam/session-state";
import { useExam, useHydrated, type Session } from "@/lib/exam/store";

export const Route = createFileRoute("/session")({
  component: SessionRoute,
});

function SessionRoute() {
  const hydrated = useHydrated();
  const session = useExam((state) => state.session);
  if (!hydrated) return <div className="h-screen bg-paper" />;
  if (!session) {
    return (
      <main className="flex h-screen flex-col items-center justify-center gap-4 bg-paper px-6 text-center">
        <p className="text-lg">No session is in progress.</p>
        <Link to="/" className="bg-signal px-4 py-3 font-semibold text-signal-ink">
          Back to KubeKeepr
        </Link>
      </main>
    );
  }
  return <ActiveSession session={session} />;
}

function ActiveSession({ session }: { session: Session }) {
  const grading = useGrading(session);
  if (grading.phase === "ended") {
    return <Report session={session} grades={grading.grades} score={grading.score} />;
  }
  if (grading.phase === "grade") return <TimeUp grading={grading} />;
  if (sessionRuntime(session) === "desktop") return <DesktopSession session={session} grading={grading} />;
  return <SessionView session={session} grading={grading} />;
}
