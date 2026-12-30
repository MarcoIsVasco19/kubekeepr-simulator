# CI runners

The Quality gate (`ci.yml`), kind E2E and minikube E2E (`e2e.yml`) all use the
same runner switch. The `CI_RUNNER` repository variable chooses the machine. Job
`runs-on` values are not hardcoded to a personal runner's labels.

Automatic detection looks for an online self-hosted runner. A busy runner
still counts: the job queues until that machine is free. The runner that
picked up this repository's first self-hosted run is the Mac `kubekeep`.

## Precedence

A fixed `CI_RUNNER` value wins. Detection runs only when the variable is
exactly `auto`.

| `CI_RUNNER` | Detect job | CI job runner |
| --- | --- | --- |
| unset | skipped | `ubuntu-latest` |
| `"ubuntu-latest"` | skipped | `ubuntu-latest` |
| `["self-hosted"]` | skipped | that self-hosted runner |
| any other JSON label string or array | skipped | that fixed value |
| `auto` | runs on `ubuntu-latest` | self-hosted runner if a matching runner is online, otherwise `ubuntu-latest` |

Unset keeps the GitHub-hosted default. Detection is opt-in through `auto`,
so deleting `CI_RUNNER` still returns every job to `ubuntu-latest`.

Fixed values must be JSON: either a quoted runner label string
(`"ubuntu-latest"`) or a label array (`["self-hosted"]`). The
literal `auto` is not JSON and is not a runner label.

Set the variable to the labels on the registered runner. Do not copy a
label set from another machine.

## How detection works

When `CI_RUNNER` is `auto`, both workflows first call `select-runner.yml` through
a job named `detect_runner`, which runs on `ubuntu-latest`. It does not check out the repository and does not run setup
actions. It calls
`GET /repos/MarcoIsVasco19/sealegs_sim/actions/runners` and looks for a
runner that is `online` and has the `self-hosted` label.

- If such a runner is online, the CI jobs use `["self-hosted"]`.
  A busy runner still counts: the jobs queue on that machine until the
  current job finishes.
- If no matching runner is online, the CI jobs use `ubuntu-latest`.
- If `RUNNER_STATUS_TOKEN` is missing, or the API call fails, the detect job
  still succeeds and falls back to `ubuntu-latest`. The job summary records
  that fallback.

The detect job writes the chosen runner and the reason to the workflow run
summary.

## Secret and token permissions

Store a fine-grained personal access token as the repository secret
`RUNNER_STATUS_TOKEN`. Never put the token in a workflow file.

Create the token on this repository only, with:

| Permission | Access |
| --- | --- |
| Administration | Read-only |
| Metadata | Read-only (GitHub requires this on every fine-grained token) |

`GET /repos/{owner}/{repo}/actions/runners` needs Administration read. The
default `GITHUB_TOKEN` cannot call that endpoint. Actions read is not
required.

The token owner must have admin access to the repository.

```bash
gh secret set RUNNER_STATUS_TOKEN -R MarcoIsVasco19/sealegs_sim
```

Paste the token when prompted. Do not pass it on the command line.

## Fork and pull request security

`detect_runner` runs only when the pull request head is this repository.
Fork pull requests skip that job, so they never receive
`RUNNER_STATUS_TOKEN`. The detect job does not check out pull request code.

Jobs that would run on a self-hosted runner also skip fork pull requests.
A fork may still run the Quality gate and a labelled kind E2E on `ubuntu-latest` when
`CI_RUNNER` is unset or `"ubuntu-latest"`. Those hosted jobs do not receive
the runner-status token.

## Cost and hosted quota

Each run with `CI_RUNNER=auto` spends about 1 GitHub-hosted minute on
`detect_runner`, even when the later jobs run on the self-hosted runner. If
detection selects `ubuntu-latest`, those jobs spend additional hosted
minutes.

While GitHub-hosted minutes are blocked by billing or a spending limit,
`detect_runner` itself cannot start, so `CI_RUNNER=auto` cannot run CI. A
fixed `CI_RUNNER` value skips detection and does not need that hosted
minute. Pin the self-hosted runner until hosted minutes are available
again.

## Pin CI to the self-hosted runner

Use the labels on the registered runner. The usual Linux set is:

```bash
gh variable set CI_RUNNER --body '["self-hosted"]' -R MarcoIsVasco19/sealegs_sim
```

A fixed value skips detection. If that value points at the self-hosted
runner and the runner is offline, the jobs queue for up to 24 hours.

## Enable automatic runner selection

Add `RUNNER_STATUS_TOKEN` first, then:

```bash
gh variable set CI_RUNNER --body 'auto' -R MarcoIsVasco19/sealegs_sim
```

`auto` needs about 1 hosted minute for `detect_runner`. Do not use `auto`
while hosted minutes are blocked.

## Return CI to GitHub-hosted runners

```bash
gh variable delete CI_RUNNER -R MarcoIsVasco19/sealegs_sim
```

```bash
gh variable set CI_RUNNER --body '"ubuntu-latest"' -R MarcoIsVasco19/sealegs_sim
```

## Self-hosted prerequisites

- GitHub Actions runner 2.327.1 or newer.
- Docker installed and reachable by the runner user (`docker info` must
  succeed). kind and minikube both use the Docker driver. On the Mac
  runner this is Docker Desktop, and Homebrew is added to `PATH` from
  `/opt/homebrew/bin` or `/usr/local/bin`. If the daemon is down, CI tries
  to start Docker Desktop and then the sockets under `~/.docker/run`,
  Colima, and OrbStack. The job prints `docker info` when none of those
  work.
- `actions/setup-node` cache is enabled only on GitHub-hosted runners.
  Passing `cache: false` makes that action fail with
  `Caching for 'false' is not supported`.
- Enough CPU and RAM for two 3-node kind clusters. Plan on at least 4 CPUs
  and 16 GB RAM. The manual minikube job caps each profile at 2 CPUs and
  1800 MB so both clusters can share that machine.
- The workflow installs Node 22, kubectl `v1.32.13`, kind `v0.27.0`, and
  minikube `v1.39.0`. It does not assume those tools are preinstalled.
- `jq`, for the job that suggests the E2E. Recent macOS versions include it.
- Playwright Chromium. If the runner user has passwordless `sudo`, CI
  installs the OS libraries with `--with-deps`. Otherwise install those
  libraries on the machine first.
- CI chooses a free localhost port at runtime for the dev server and for
  each production preview. It does not require ports 8080 or 8081 to be
  free, and it does not kill a listener it did not start.
- The runner process must be running and able to reach GitHub.
- This repository uses SHA-256 object IDs. CI checks the code out with
  `git init --object-format=sha256` instead of `actions/checkout`, because
  that action initializes a SHA-1 repository and the fetch then fails with
  `mismatched algorithms: client sha1; server sha256`.

Cluster names stay `cluster1` and `cluster2`, and the exam desktop's compose
project stays `ckne-exam`. On a runner that is also your workstation, a CI run
therefore removes a lab you have open there. Every cluster job deletes
leftover clusters and the desktop before it starts and again in an `always()` step. The
concurrency group `sealegs-sim-e2e` lets only one cluster job run at a time, so
two runs cannot fight over those clusters. GitHub keeps one waiting job in that
group: a newer one replaces it.

The nightly run starts at 02:17 UTC. If the runner is asleep or offline, the job
waits and starts when it is back, which can be while you are working. The Quality
gate never touches clusters, but it waits while an E2E job occupies the only
runner.

## Require the Quality gate before merging

GitHub offers branch rules for private repositories only on a paid plan. After an
upgrade, or once the repository is public, add a ruleset for `main` that requires
the status check **Quality gate**. Do not require the E2E jobs: they are skipped
on most pull requests. Before making the repository public, review the fork
settings for the self-hosted runner.
