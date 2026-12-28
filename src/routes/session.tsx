import { createFileRoute, Link } from "@tanstack/react-router";
import { SessionView } from "@/components/exam/SessionView";
import { useExam, useHydrated } from "@/lib/exam/store";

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
          Back to CKNE Lab
        </Link>
      </main>
    );
  }
  return <SessionView session={session} />;
}
