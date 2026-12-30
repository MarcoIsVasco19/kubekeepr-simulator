# Contributing

Every change goes through a pull request, and the maintainer merges it. Before proposing something larger, read the [design principles](docs/design-principles.md) and [project goals](docs/project-goals.md).

## Set up

CI uses Node 22, so use that version for development.

```bash
npm ci
npm run dev
```

This starts the app with the browser simulator. To work on the other modes, see [Exam desktop](docs/exam-desktop.md) and [Local clusters](docs/local-clusters.md).

## Check your change

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

With Playwright's Chromium installed (`npx playwright install chromium`), run the browser tests that need no cluster against that build:

```bash
npm run e2e:ui
```

`npm test` includes the solution grader and the local-cluster loader. With the dev server running, `npm run check:auth` runs the auth check that CI also uses.

## Run the end-to-end tests

> [!WARNING]
> `e2e:ci` deletes any existing `cluster1`, `cluster2` and exam desktop, both before and after the run.

You need Node 22, Docker, `kubectl` and kind. On macOS, install a newer bash first (`brew install bash`); the script does not support the built-in version 3.2.

```bash
npm ci
npx playwright install chromium
npm run e2e:ci
```

To run it with minikube, use `CKNE_PROVIDER=minikube npm run e2e:ci`.

You can also run the parts separately:

| Command | What it does |
| --- | --- |
| `npm run local:up` | Create and seed the clusters |
| `npm run e2e:local` | Grade 0, solve, grade 100, compare with the simulator, reset |
| `npm run e2e:solve` | Apply the official solutions |
| `npm run e2e:exam` | Test only the exam desktop |
| `npm run grade` | Grade the clusters |
| `npm run local:down` | Delete the clusters |

## What CI runs

| Job | When | What it checks |
| --- | --- | --- |
| **Quality gate** | Every pull request and push to `main` | Typecheck, lint (including shell scripts and workflows), unit tests, production build, auth check, browser tests without a cluster |
| **kind E2E** | Every night on `main`, on pull requests labelled `e2e`, and manually | The full `npm run e2e:ci` flow |
| **minikube E2E** | Manually | Grading from 0 to 100 and back on minikube |

Don't merge a pull request while its Quality gate is red. GitHub does not block the merge for you.

CI adds the `e2e-suggested` label when a pull request changes files that only the E2E covers fully, such as `exam/`, `local/`, the cluster or exam scripts, the grader or the simulator. It is a reminder and starts nothing. Before merging such a pull request, add the `e2e` label yourself. The kind job then runs, and again on every later push, so add the label once you have finished pushing. The file list is in the `suggest-e2e` job in `ci.yml`. To start either E2E job by hand, use **Actions → E2E → Run workflow**. The nightly run skips the kind job when `main` has not changed since its last green nightly run.

The kind job covers:

- **Grading:** a fresh lab scores 0/100, the official solutions score 100/100, and a reset returns to 0. The simulator and the real clusters must agree on every task.
- **Exam desktop:** every task is solved from the desktop over SSH.
- **Interface:** Playwright drives the app and the desktop.
- **Safety and errors:** production grading stays off without `CKNE_LOCAL=1`, a missing context gives a clear error, and a missing CRD still produces a report.

The minikube job sets `CKNE_MINIKUBE_CPUS=2` and `CKNE_MINIKUBE_MEMORY=1800` so both clusters fit on one runner.

When a job fails, it uploads `artifacts/e2e/` with the logs, any grade output and any Playwright trace. For where CI runs and how fork pull requests are handled, see [CI runners](docs/ci-runners.md).
