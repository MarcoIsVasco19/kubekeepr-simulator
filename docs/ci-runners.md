# CI runners

Every CI job runs on a GitHub-hosted `ubuntu-latest` runner: the Quality gate
(`ci.yml`), and kind E2E and minikube E2E (`e2e.yml`). Standard hosted runners are
free for public repositories.

## No self-hosted runners

Do not register a self-hosted runner on this repository while it is public.

A pull request from a fork runs the fork's own copy of the workflow files. A check
in our workflows cannot stop a fork from asking for `runs-on: self-hosted`, so any
registered runner could end up running a stranger's code. The only complete
protection is to have no such runner.

## Fork pull requests

- The Quality gate runs on fork pull requests, with a read-only token and no
  secrets.
- The kind E2E runs on a fork pull request once a maintainer adds the `e2e` label.
- The job that suggests the E2E skips forks, because their token cannot write
  labels.

Set these under **Settings → Actions → General** once the repository is public:

- **Approval for running fork pull request workflows from contributors:** Require
  approval for all external contributors.
- **Workflow permissions:** Read repository contents and packages permissions.

Read a fork's changes, above all under `.github/` and `scripts/`, before you approve
its run. Do not use the `pull_request_target` trigger: it ignores the approval
setting and runs with this repository's secrets.

## How the jobs work

- Actions installs Node 22, kubectl `v1.32.13`, kind `v0.27.0` and minikube
  `v1.39.0`. The manual minikube job caps each profile at 2 CPUs and 1800 MB so
  both clusters fit on one runner.
- This repository uses SHA-256 object IDs. CI checks the code out with
  `git init --object-format=sha256` instead of `actions/checkout`, because that
  action initializes a SHA-1 repository and the fetch then fails with
  `mismatched algorithms: client sha1; server sha256`.
- CI chooses a free localhost port at runtime for the dev server and for each
  production preview.
- The concurrency group `kubekeepr-simulator-e2e` lets one cluster job run at a time.
  GitHub keeps one waiting job in that group: a newer one replaces it.
- The nightly run starts at 02:17 UTC.

## Require the Quality gate before merging

GitHub offers branch rules for private repositories only on a paid plan. Once the
repository is public, add a ruleset for `main` that requires the status check
**Quality gate**. Do not require the E2E jobs: they are skipped on most pull
requests.
