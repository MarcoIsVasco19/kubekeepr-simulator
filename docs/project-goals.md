Approved by the maintainer on 2026-12-29. Change deliberately: note the date, old wording and reason.

# Project goals

## Top-level outcome

Kubernetes engineers can prepare for CNCF Kubernetes certification exams with realistic, timed, hands-on practice in KubeKeepr, either in a browser or on their own laptop. The CKNE track is available now. CKA, CKAD and CKS tracks are coming soon.

## Success measures

Baselines are only what has actually been observed; targets and dates are proposals:

- Grader correctness on both backends: official solutions score 100/100 and a fresh seed scores 0/100, checked in CI. Baseline: the browser sim passes in solve.test.ts; local mode is checked by the kind E2E (`npm run e2e:ci`) on pull requests labelled `e2e`, nightly on `main`, and when started by hand. Target: both backends checked in CI by 31 Jan 2027.
- Time from clone to first local grade on a laptop. Baseline: unknown, to be measured in the first kind smoke run. Target: 10 minutes or less with kind.
- Health of main: 95% or more of CI runs green over a rolling 30 days. Baseline: CI runs on every pull request and on pushes to `main`.
- Community: completed exam sessions and merged external PRs. Baseline: 0. Targets set after launch. Stars are deliberately excluded as a vanity metric.

## Subsystems

### Browser sim engine (engine.ts, seed.ts)

- **Measure:** every task's solution can be done in the simulated terminal.
- **Guardrail:** no regressions in solve.test.ts.

### Questions and grader

- **Measure:** the same object state gets the same task results in the sim and on a live cluster.
- **Guardrails:** 20 tasks, 100 points and a 66 pass mark unless the maintainer decides otherwise.

### Local cluster tooling (scripts/, local/)

- **Measure:** local:up, then seed, then grade works on kind, and on minikube when run on demand.
- **Guardrail:** setup time and RAM must not grow.

### Exam desktop (exam/, scripts/exam-*.sh)

- **Measure:** every official solution, run from the desktop over ssh, scores 100/100 in CI, and a reset returns to 0/100.
- **Guardrails:** fits in Docker Desktop with 8 GB next to both kind clusters; reachable from loopback only; no code or content from BSL-licensed simulators.

### Web UI

- **Measure:** all three modes work end to end in Playwright.
- **Guardrails:** no cluster data leaves the server; the mobile layout doesn't overflow.

### CI/QA

- **Measure:** green rate on main and time to get E2E feedback.
- **Guardrail:** CI on a PR stays under about 15 minutes.

### Docs and community

- **Measure:** a new user can get through the README alone.
- **Guardrail:** every public reply is approved by the maintainer.

## How new ideas are evaluated

For each new feature request or idea (for example adding real Cilium, a new simulator or new tasks), first write it as a claim that could turn out false. Decide what evidence would confirm or rule it out, and name which goal and principle it serves. Then check the cheapest evidence first: the codebase, the official CNCF/CKNE curriculum, the upstream Kubernetes, Cilium and Gateway API docs, and a small prototype or CI measurement. The verdict is build, cheap test first (with a pass threshold), or drop, backed by two or three sourced facts. Unknowns are marked as unknown, never made up.

## Changes

- **2026-12-29:** added the exam desktop subsystem. The Web UI measure used to read "both modes work end to end in Playwright". Reason: the remote desktop is now the main exam mode, and the browser simulator stays as the no-install one.
- **2026-12-31:** the top-level outcome used to read "Kubernetes engineers can prepare for the CKNE exam with realistic, timed, hands-on practice, either in a browser or on their own laptop." Reason: the product is now KubeKeepr, a multi-exam simulator. The CKNE track is available; CKA, CKAD and CKS are coming soon. Success-measure baselines that still described a private repo, missing CI, or an unbooted local cluster were updated to match the current public repository.
