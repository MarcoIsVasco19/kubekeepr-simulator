# CKNE Lab

Unofficial practice lab for the Certified Kubernetes Network Engineer performance exam.

Twenty weighted tasks, two simulated clusters, and a two-hour clock. Read the task, switch context, edit the live objects, and score only when every check passes. The pass mark in this lab is 66/100.

## Run locally

```bash
npm install
npm run dev
```

## Scripts

- `npm run dev` — development server
- `npm run build` — production build
- `npm run typecheck` — TypeScript check
- `npm test` — unit tests, including the solution grader and the local-cluster loader
- `npm run grade` — grade live `cluster1` and `cluster2` contexts (exit 1 below 66, exit 2 if kubectl cannot read them)
- `npm run local:up` — create both clusters, install CRDs, seed the broken lab, write evidence files
- `npm run local:seed` — reset those clusters to the broken lab state
- `npm run local:down` — delete both clusters
- `npm run local:workspace` — write `/opt/course` evidence under `local/workspace/opt/course`

## Local clusters

The browser simulator stays the default. Local mode uses the same 20 tasks and the same `questions[].grade` checks against two real clusters, exposed as kubeconfig contexts `cluster1` and `cluster2`.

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
