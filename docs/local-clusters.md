# Local clusters

Solve the same 20 tasks on two real clusters from your own terminal. They are available as the kubeconfig contexts `cluster1` and `cluster2`.

## Start the clusters

You need Node 22+, Docker, `kubectl`, and either `kind` (default) or `minikube`. Run `npm ci` once if you have not used the installer.

> [!WARNING]
> If your kubeconfig already has a context called `cluster1` or `cluster2`, rename it first. `local:up` and `local:seed` use whatever those names point at, and they delete and recreate the lab's namespaces there.

```bash
npm run local:up                            # kind
npm run local:up -- --provider minikube     # or minikube
```

Each cluster has three nodes. `CKNE_PROVIDER=minikube` works in place of the flag, and `CKNE_MINIKUBE_DRIVER` changes the minikube driver from `docker`.

## Solve the tasks

Start the app with `npm run dev`, choose **Local clusters**, and work in your own terminal:

```bash
kubectl config use-context cluster1
kubectl get nodes -L ckne.lab/node,role
```

Files that tasks place under `/opt/course` are in `local/workspace/opt/course`. For example, the TLS task becomes:

```bash
kubectl --context cluster1 -n edge create secret tls shop-tls \
  --cert=local/workspace/opt/course/18/tls.crt \
  --key=local/workspace/opt/course/18/tls.key
```

`npm run local:workspace` writes those files again without touching the clusters.

## Grade your work

Choose **Check my cluster** in the app, or run:

```bash
npm run grade
```

The command exits with 0 for a pass, 1 for a score below 66, and 2 if it cannot read the clusters.

The app runs a fixed list of `kubectl get` calls on the server and returns only the score and the result of each check. Cluster objects and Secrets stay on the server.

Grading works with `npm run dev`. A production server refuses unless `CKNE_LOCAL=1` is set in its environment. Leave it unset on any deployment that should not read a kubeconfig.

## Reset or delete

```bash
npm run local:seed                          # back to the broken lab
npm run local:down                          # delete both kind clusters
npm run local:down -- --provider minikube   # delete both minikube clusters
```

`npm run local:up` also resets the lab when the clusters already exist.

## What gets installed

Both providers keep their default CNI. Setup adds only the custom resource definitions (CRDs) the tasks use, so Cilium, Calico, Istio and the other projects are not running:

| Project | Kinds |
| --- | --- |
| Calico | `IPPool` |
| Multus | `NetworkAttachmentDefinition` |
| Cilium | `CiliumNode`, `CiliumBGPClusterConfig`, `CiliumLoadBalancerIPPool`, `CiliumEgressGatewayPolicy`, `CiliumNetworkPolicy` |
| Gateway API | `GatewayClass`, `Gateway`, `HTTPRoute` |
| Gateway API Inference Extension | `InferencePool` |
| Istio | `PeerAuthentication`, `AuthorizationPolicy` |
| Multi-Cluster Services (MCS) | `ServiceExport` |

### Node names

Tasks refer to `node1`, `node2` and `node3`. Setup assigns these as the label `ckne.lab/node`, in sorted name order:

| Task name | kind | minikube |
| --- | --- | --- |
| `node1` | `cluster1-control-plane` | `cluster1` |
| `node2` (also `role=egress`) | `cluster1-worker` | `cluster1-m02` |
| `node3` | `cluster1-worker2` | `cluster1-m03` |

`cluster2` follows the same pattern.

The pod CIDR task patches `spec.ipam.podCIDRs` on the `CiliumNode` called `node2`. It does not use `Node.spec.podCIDR`, which cannot be changed on a real cluster.

## Troubleshooting

| Message | What to do |
| --- | --- |
| `missing required command: …` | Install that tool and run the command again. |
| `context cluster1 is missing` or `kubeconfig is missing context cluster1` | Run `npm run local:up`. |
| `seeding failed` or `seeding interrupted` | Run `npm run local:seed` again. |
| `Local cluster grading is disabled` | You are using a production server. See [Grade your work](#grade-your-work). |
