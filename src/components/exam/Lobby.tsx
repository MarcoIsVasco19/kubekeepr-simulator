import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { BookOpen, Clock, Flag, TerminalSquare } from "lucide-react";
import { DOMAINS, type DomainId } from "@/lib/exam/questions";
import { getExamDesktop, type DesktopStatus } from "@/lib/exam/desktop";
import { sessionRuntime } from "@/lib/exam/session-state";
import { useExam, useHydrated, type Runtime, type Session } from "@/lib/exam/store";
import { useWideScreen } from "./useWideScreen";

const STUDY: Record<DomainId, string[]> = {
  cni: [
    "Install and configure CNI plugins",
    "IPAM and pod CIDR allocation",
    "ip, iptables, and tcpdump",
    "Pod-to-pod and DNS connectivity",
    "Multi-interface pods",
  ],
  svc: [
    "ClusterIP, NodePort, headless, manual endpoints",
    "kube-proxy and eBPF replacement",
    "CoreDNS Corefile and stub domains",
    "Broken selectors, ports, and readiness",
    "Gateway and HTTPRoute",
  ],
  adv: [
    "Inference-aware routing for LLM traffic",
    "BGP and LoadBalancer advertisement",
    "Egress gateways",
    "Cluster mesh identity and ServiceExport",
  ],
  sec: [
    "Default-deny NetworkPolicy, including DNS",
    "Cilium L7 HTTP policy",
    "WireGuard node encryption",
    "Gateway TLS termination",
    "STRICT mTLS and workload principals",
  ],
  obs: [
    "Hubble flow logs and metric series",
    "Traces that name the wrong upstream port",
    "Readiness flaps hiding behind a 503",
  ],
};

const RUNTIMES: { id: Runtime; label: string; resume: string }[] = [
  { id: "desktop", label: "Exam desktop", resume: "exam desktop" },
  { id: "sim", label: "Browser simulator", resume: "simulator" },
  { id: "local", label: "Local clusters", resume: "local clusters" },
];

const POLL_MS = 5_000;

/** Null until the first answer. Keeps asking while `watch` is true, so exam:up shows up by itself. */
function useDesktopStatus(watch: boolean): DesktopStatus | null {
  const [status, setStatus] = useState<DesktopStatus | null>(null);
  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    async function ask() {
      const next = await getExamDesktop().catch(
        (): DesktopStatus => ({ state: "down", message: "The lab server is not answering." }),
      );
      if (stopped) return;
      setStatus(next);
      if (watch && next.state !== "disabled") timer = window.setTimeout(() => void ask(), POLL_MS);
    }
    void ask();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [watch]);
  return status;
}

export function Lobby() {
  const hydrated = useHydrated();
  const session = useExam((state) => state.session);
  const start = useExam((state) => state.start);
  const navigate = useNavigate();
  const shown: Session | null = hydrated ? session : null;
  const [choice, setChoice] = useState<Runtime | null>(null);
  const wide = useWideScreen();
  const desktop = useDesktopStatus(choice === "desktop");
  const runtime = choice ?? (wide && desktop?.state === "ready" ? "desktop" : "sim");
  const blocked = runtime === "desktop" && !(wide && desktop?.state === "ready");

  function begin(mode: "exam" | "practice") {
    start(mode, runtime);
    void navigate({ to: "/session" });
  }

  return (
    <div className="min-h-screen bg-paper text-ink">
      <header className="border-b border-steel bg-steel text-chrome-fg">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 md:px-8">
          <p className="font-mono text-sm tracking-wide">KubeKeepr</p>
          <p className="text-xs text-term-dim">unofficial · curriculum-aligned</p>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 md:px-8 md:py-12">
        <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
          <div>
            <p className="font-mono text-xs tracking-widest text-signal">PERFORMANCE EXAM</p>
            <h1 className="mt-3 max-w-xl text-4xl font-semibold leading-tight tracking-tight md:text-6xl">
              Certified Kubernetes Network Engineer
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-muted">
              Twenty weighted tasks, two clusters, and a two-hour clock. Work the way the proctored
              desktop works: read the task, switch context, edit the live objects, and use the reference
              only when you need the API.
            </p>
            <div className="mt-6 grid max-w-xl grid-cols-3 border border-steel" role="group" aria-label="Cluster runtime">
              {RUNTIMES.map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={runtime === id}
                  onClick={() => setChoice(id)}
                  className={`px-3 py-3 text-sm font-semibold ${runtime === id ? "bg-steel text-chrome-fg" : "bg-paper text-steel"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {runtime === "desktop" ? (
              <DesktopNote status={desktop} wide={wide} onSimulator={() => setChoice("sim")} />
            ) : (
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted">
                {runtime === "sim"
                  ? "kubectl in this page runs against two simulated clusters. Nothing leaves the browser."
                  : "Use your own terminal against kubeconfig contexts cluster1 and cluster2. Check my cluster reads them with kubectl and grades the same tasks. kind is the default; minikube is npm run local:up -- --provider minikube."}
              </p>
            )}
            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => begin("exam")}
                disabled={blocked}
                className="bg-signal px-5 py-3 text-base font-semibold text-signal-ink disabled:opacity-50"
              >
                Start 120-minute exam
              </button>
              <button
                type="button"
                onClick={() => begin("practice")}
                disabled={blocked}
                className="border border-steel bg-paper px-5 py-3 text-base font-semibold text-steel disabled:opacity-50"
              >
                Practice, untimed
              </button>
            </div>
            {shown && (
              <p className="mt-4 text-sm">
                <Link to="/session" className="font-semibold text-signal underline">
                  Resume {shown.mode === "exam" ? "exam" : "practice"}
                </Link>
                <span className="text-muted">
                  {" "}
                  · {RUNTIMES.find(({ id }) => id === sessionRuntime(shown))?.resume} · task {shown.qIndex + 1} of 20
                </span>
              </p>
            )}
            <p className="mt-6 max-w-xl text-sm leading-relaxed text-muted">
              Pass mark in this lab is 66/100, the same bar as the other CNCF performance exams. Confirm
              the official CKNE cut score before exam day. A task scores only when every check passes.
            </p>
          </div>

          <aside className="border border-rule bg-paper-2">
            <div className="grid grid-cols-3 border-b border-rule">
              <Stat k="Tasks" v="20" />
              <Stat k="Minutes" v="120" />
              <Stat k="Clusters" v="2" />
            </div>
            <ol className="divide-y divide-rule">
              {DOMAINS.map((domain) => (
                <li key={domain.id} className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="font-medium">{domain.name}</p>
                    <p className="font-mono text-sm text-muted">{domain.weight}%</p>
                  </div>
                  <div className="mt-2 h-1.5 bg-rule">
                    <div className="h-full bg-steel" style={{ width: `${(domain.weight / 25) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ol>
          </aside>
        </div>

        <section className="mt-14 grid gap-4 md:grid-cols-3">
          <Feature
            icon={<TerminalSquare aria-hidden />}
            title="Shell, not a quiz"
            body="kubectl get, apply, patch, annotate, and edit run against two simulated clusters. Heredocs, --context, and k all work."
          />
          <Feature
            icon={<BookOpen aria-hidden />}
            title="Docs beside the task"
            body="A short reference for the APIs these tasks use: Gateway, Cilium, CoreDNS, Multus, NetworkPolicy, Istio identity."
          />
          <Feature
            icon={<Flag aria-hidden />}
            title="Flag, then score"
            body="Flag a task and move on. The exam hides the solution until you end or the clock does. Practice can grade one task at a time."
          />
        </section>

        <section className="mt-14">
          <div className="flex items-end justify-between gap-4">
            <h2 className="text-2xl font-semibold tracking-tight">What the curriculum actually lists</h2>
            <Clock className="hidden text-muted md:block" aria-hidden />
          </div>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">
            Tasks are original scenarios mapped to the CNCF CKNE domains — Core Infrastructure and CNI,
            Service Networking and DNS, Advanced Traffic Management, Network Security and Policy, and
            Observability. They are not copies of killer.sh, sailor.sh, or the live exam.
          </p>
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {DOMAINS.map((domain) => (
              <article key={domain.id} className="border border-rule p-4">
                <h3 className="font-semibold">
                  {domain.name}
                  <span className="ml-2 font-mono text-sm font-normal text-muted">{domain.weight}%</span>
                </h3>
                <ul className="mt-3 space-y-1 text-sm leading-relaxed text-muted">
                  {STUDY[domain.id].map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>

        <section className="mt-14 border border-rule bg-paper-2 p-4 md:p-6">
          <h2 className="text-xl font-semibold">Before the first task</h2>
          <pre className="mt-4 overflow-x-auto font-mono text-sm leading-relaxed text-ink">{`kubectl config use-context cluster1
cat > /tmp/obj.yaml <<'EOF'
apiVersion: v1
kind: ConfigMap
metadata:
  name: notes
  namespace: default
data:
  ok: "yes"
EOF
kubectl apply -f /tmp/obj.yaml`}</pre>
          <p className="mt-4 max-w-3xl text-sm leading-relaxed text-muted">
            The browser simulator grades every manifest immediately. There is no kubelet behind that prompt.
            Local cluster mode keeps the same tasks and the same grader, and points them at two real
            clusters you start with kind or minikube. The exam desktop uses those clusters too. In local
            cluster mode, evidence files from /opt/course land in
            local/workspace/opt/course. On the real exam the same commands hit a remote cluster, and paste
            is often Ctrl+Shift+C / Ctrl+Shift+V inside the remote terminal. The exam desktop does the same; in
            the simulator, ordinary paste works.
          </p>
        </section>
      </main>
    </div>
  );
}

function DesktopNote({
  status,
  wide,
  onSimulator,
}: {
  status: DesktopStatus | null;
  wide: boolean;
  onSimulator: () => void;
}) {
  return (
    <div className="mt-3 max-w-xl space-y-2 text-sm leading-relaxed text-muted">
      <p>
        A remote Linux desktop beside the tasks, like the proctored exam. You work over ssh against two real
        clusters on this computer.
      </p>
      {!wide ? (
        <p className="text-ink">
          It needs a window at least 900 pixels wide. Open this page on a larger screen, or{" "}
          <button type="button" className="font-semibold text-signal underline" onClick={onSimulator}>
            use the simulator here
          </button>
          .
        </p>
      ) : (
        <p className="text-ink" role="status">
          {status === null && "Looking for the desktop…"}
          {status?.state === "ready" && <span className="font-semibold text-ok">The desktop is ready.</span>}
          {status?.state === "disabled" && status.message}
          {status?.state === "down" && (
            <>
              {status.message} Run <Command>npm run exam:up</Command> in the lab folder. This page notices when it
              is ready.
            </>
          )}
        </p>
      )}
      {status?.state !== "disabled" && (
        <p>
          Work in the clusters carries over between attempts. For a clean start, run{" "}
          <Command>npm run exam:reset</Command> first.
        </p>
      )}
    </div>
  );
}

function Command({ children }: { children: string }) {
  return <code className="bg-paper-2 px-1 font-mono whitespace-nowrap text-ink">{children}</code>;
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className="px-4 py-4">
      <p className="font-mono text-2xl font-medium">{v}</p>
      <p className="text-xs tracking-wide text-muted">{k}</p>
    </div>
  );
}

function Feature({ icon, title, body }: { icon: ReactNode; title: string; body: string }) {
  return (
    <article className="border border-rule p-4">
      <div className="text-steel">{icon}</div>
      <h2 className="mt-3 font-semibold">{title}</h2>
      <p className="mt-2 text-sm leading-relaxed text-muted">{body}</p>
    </article>
  );
}
