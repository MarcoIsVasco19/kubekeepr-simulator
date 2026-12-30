# CKNE Lab

Unofficial practice lab for the Certified Kubernetes Network Engineer performance exam.

Twenty weighted tasks, two clusters, and a two-hour clock. Read the task, switch context, edit the live objects, and score only when every check passes. The pass mark in this lab is 66/100.

## Three ways to practise

| Mode | What you get | Needs |
| --- | --- | --- |
| **Exam desktop** | Tasks on the left, a remote Linux desktop on the right, SSH to the exam host, real clusters. Closest to the real exam. | Docker, kind, kubectl |
| **Browser simulator** | A simulated shell and clusters in the page. | Nothing |
| **Local clusters** | The same real clusters, from your own terminal. | Docker, kubectl, kind or minikube |

All three use the same tasks and the same grader.

## Run locally

```bash
npm install
npm run dev
```

That is enough for the browser simulator. For the exam desktop, run this as well:

```bash
npm run exam:up
```

Then open the app and choose **Exam desktop**.

## Scripts

- `npm run dev` — development server
- `npm run build` — production build
- `npm run typecheck` — TypeScript check
- `npm test` — unit tests, including the solution grader and the local-cluster loader
- `npm run grade` — grade live `cluster1` and `cluster2` contexts (exit 1 below 66, exit 2 if kubectl cannot read them)
- `npm run exam:up` — start the clusters and the exam desktop
- `npm run exam:reset` — reset the lab and the desktop for a new attempt
- `npm run exam:down` — stop the exam desktop (`-- --clusters` also deletes both clusters)
- `npm run local:up` — create both clusters, install CRDs, seed the broken lab, write evidence files
- `npm run local:seed` — reset those clusters to the broken lab state
- `npm run local:down` — delete both clusters
- `npm run local:workspace` — write `/opt/course` evidence under `local/workspace/opt/course`

## Exam desktop

You work the way the exam documents it. The desktop machine is called `base` and has a terminal, Firefox, VSCodium and a text editor, but no kubectl. Each task names a host, so open the terminal and connect first:

```bash
ssh ckne1
kubectl config use-context cluster1
k get nodes
```

`ckne1` has kubectl with the `k` alias and completion, yq, jq, curl, wget, man, vim and nano. `sudo -i` works. Evidence files are under `/opt/course`.

- **Copy and paste:** click a command in the task to put it on the desktop's clipboard. Paste with `Ctrl+Shift+V` in the terminal and `Ctrl+V` elsewhere.
- **Docs:** Firefox opens only the documentation the lab allows. Treat that as an exam rule, not as a security boundary.
- **New attempt:** `npm run exam:reset` restores the broken lab and gives you a clean desktop. Starting a session in the page does not reset the clusters.
- **Memory:** give Docker about 8 GB.

The desktop listens on `127.0.0.1` only. The first `exam:up` generates a password and SSH keys in `local/exam/`, which git ignores; `exam:reset` replaces them. The page gives the password only to a browser on this computer. Set `CKNE_DESKTOP_PORT` if port 6901 is taken. The desktop has no route to the clusters; only `ckne1` does.

This mode was written from scratch on open-source parts (XFCE, TigerVNC, noVNC, kind). It contains no code or questions from killer.sh or CK-X.

## Local clusters

The lobby preselects the exam desktop when it is running and the browser simulator otherwise. Local mode uses the same 20 tasks and the same `questions[].grade` checks against two real clusters, exposed as kubeconfig contexts `cluster1` and `cluster2`.

Prerequisites: `kubectl`, and either `kind` (default) or `minikube`. Both providers keep the default CNI. Setup only installs the CRDs the tasks apply — Calico `IPPool`, Multus `NetworkAttachmentDefinition`, Cilium `CiliumNode`, `CiliumBGPClusterConfig`, `CiliumLoadBalancerIPPool`, `CiliumEgressGatewayPolicy`, `CiliumNetworkPolicy`, Gateway API, Gateway API Inference Extension `InferencePool`, Istio `PeerAuthentication` and `AuthorizationPolicy`, and MCS `ServiceExport`. No CNI daemon is installed.

```bash
# kind, two 3-node clusters
npm run local:up

# or minikube (driver defaults to docker; override with CKNE_MINIKUBE_DRIVER)
npm run local:up -- --provider minikube
CKNE_PROVIDER=minikube npm run local:up
```

`npm run local:up` and `npm run local:seed` reset the lab namespaces and rewrite the broken objects. Work in your own terminal:

```bash
kubectl config use-context cluster1
kubectl get nodes -L ckne.lab/node,role
```

kind names nodes `cluster1-control-plane`, `cluster1-worker`, and `cluster1-worker2`. minikube names them `cluster1`, `cluster1-m02`, and `cluster1-m03` (or `minikube-m02` on the default profile). Setup labels them `ckne.lab/node=node1|node2|node3` in sorted name order. `node2` also gets `role=egress`. The pod CIDR task patches `CiliumNode` `node2` (`spec.ipam.podCIDRs`), not `Node.spec.podCIDR`, which is immutable on a real cluster.

Evidence the simulator shows at `/opt/course` is written to `local/workspace/opt/course`. The TLS task uses that tree:

```bash
kubectl --context cluster1 -n edge create secret tls shop-tls \
  --cert=local/workspace/opt/course/18/tls.crt \
  --key=local/workspace/opt/course/18/tls.key
```

Grade from the CLI or from the lab UI. In the lobby, choose **Local clusters**, then **Check my cluster**. The button calls a server route that runs a fixed list of `kubectl get` calls — it does not accept a shell command — grades them with the same checks, and returns only the score and per-task results. Cluster objects and Secrets stay on the server.

`npm run dev` can grade a kubeconfig on the machine running the server. A production server does not, unless you set `CKNE_LOCAL=1` in that server's environment. Leave it unset on any deploy that should not read a kubeconfig.

```bash
npm run local:down
npm run local:down -- --provider minikube
```

Pass mark is still 66/100. A task scores only when every check passes.

## Project docs

- [Design principles](docs/design-principles.md)
- [Project goals](docs/project-goals.md)

## CI

GitHub Actions runs two jobs on every pull request and every push to `main`:

- **Fast checks** — `npm ci`, typecheck, lint, `npm test`, `bash -n` on the local scripts, production build, and `npm run check:auth`.
- **kind E2E** — installs kind and kubectl, runs `npm run e2e:ci`, and always tears the clusters down. That script brings the clusters up, checks node labels, grades the fresh seed at 0/100, applies the official solutions with real `kubectl`, grades 100/100, compares simulator and live per-task results, drives the UI with Playwright, checks the production `CKNE_LOCAL` gate, resets to 0/100, asserts that a missing context fails with a clear error, and checks that a missing CRD still produces a grade report. It also starts the exam desktop, solves every task from it over SSH, and drives the desktop UI (`npm run e2e:exam` runs only that part).

A third job, **minikube E2E**, runs only from **Actions → CI → Run workflow**. It uses the same 0 → 100 → reset flow with `--provider minikube`. Two 3-node minikube profiles share one runner, so CI sets `CKNE_MINIKUBE_CPUS=2` and `CKNE_MINIKUBE_MEMORY=1800`.

On failure the kind job uploads `artifacts/e2e/` (grade output and the Playwright trace).

The repository variable `CI_RUNNER` chooses GitHub-hosted `ubuntu-latest` or a self-hosted runner. See [CI runners](docs/ci-runners.md) for the precedence table, the `auto` detect job, and the commands that pin or unpin the runner. To pin CI to a Linux self-hosted runner:

```bash
gh variable set CI_RUNNER --body '["self-hosted"]' -R MarcoIsVasco19/sealegs_sim
```


### Run the E2E flow locally

Needs Docker, `kubectl`, and kind (or minikube). From the repo root:

```bash
npm ci
npx playwright install chromium
npm run e2e:ci
```

`npm run e2e:ci` uses kind by default. For minikube:

```bash
CKNE_PROVIDER=minikube npm run e2e:ci
```

The same steps are available separately: `npm run local:up`, `npm run e2e:local`, `npm run e2e:solve`, `npm run grade`, and `npm run local:down`.

