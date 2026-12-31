# KubeKeepr

KubeKeepr is an unofficial practice simulator for CNCF Kubernetes certification exams. The CKNE track is available now: 20 weighted tasks, two clusters and a two-hour clock. CKA, CKAD and CKS tracks are coming soon.

Website: [kubekeepr.dev](https://kubekeepr.dev)

![A task on the left and the remote exam desktop on the right](docs/images/exam-desktop.png)

- **Exam-like desktop:** a remote Linux desktop beside the tasks, with SSH to the exam host.
- **Real clusters:** two three-node Kubernetes clusters on your own machine.
- **Automatic grading:** a task scores only when every check passes. The pass mark is 66/100.
- **Exam or practice:** race the clock, or work untimed and grade one task at a time.
- **No-Docker option:** the same tasks in a browser simulator.

## Exams

| Exam | Status |
| --- | --- |
| CKNE — Certified Kubernetes Network Engineer | Available |
| CKA — Certified Kubernetes Administrator | Coming soon |
| CKAD — Certified Kubernetes Application Developer | Coming soon |
| CKS — Certified Kubernetes Security Specialist | Coming soon |

## Why KubeKeepr

KubeKeepr started with a Kubestronaut preparing for the CKNE who wanted a reliable way to practice on real clusters, without paying for yet another study platform. So he built one. It's free and open source, so anyone in the community can use it to skill up for their Kubernetes exams, and [contributions are welcome](CONTRIBUTING.md).

## Quick start

You need [Node 22+](https://nodejs.org/en/download), [Git](https://git-scm.com/downloads), [Docker](https://docs.docker.com/get-docker/) with about 8 GB of memory, [kind](https://kind.sigs.k8s.io/docs/user/quick-start/#installation) and [kubectl](https://kubernetes.io/docs/tasks/tools/), on macOS or Linux. Windows through WSL2 is untested.

```bash
curl -fsSL https://raw.githubusercontent.com/MarcoIsVasco19/kubekeepr-simulator/main/scripts/install.sh | bash
```

This downloads the lab into a `kubekeepr-simulator` folder, sets it up and starts it. Open <http://localhost:8080> and choose **Exam desktop**.

**No Docker?** The browser simulator needs only Node and Git:

```bash
curl -fsSL https://raw.githubusercontent.com/MarcoIsVasco19/kubekeepr-simulator/main/scripts/install.sh | bash -s -- --simulator
```

**Prefer to clone it yourself?** The same script works from a clone:

```bash
git clone https://github.com/MarcoIsVasco19/kubekeepr-simulator.git
cd kubekeepr-simulator
./scripts/install.sh    # add --simulator for the browser simulator only
```

## Ways to practice

All three modes use the same tasks and the same grader.

| Mode | What you get | Needs |
| --- | --- | --- |
| [Exam desktop](docs/exam-desktop.md) | A remote desktop and real clusters. Closest to the real exam. | Node, Docker, kind, kubectl |
| Browser simulator | A simulated shell and clusters in the page. | Node |
| [Local clusters](docs/local-clusters.md) | Real clusters, from your own terminal. | Node, Docker, kubectl, kind or minikube |

## Everyday commands

Run these in the `kubekeepr-simulator` folder.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the app |
| `npm run exam:up` | Start the clusters and the exam desktop |
| `npm run exam:reset` | Reset both for a new attempt |
| `npm run exam:down` | Stop the desktop; add `-- --clusters` to delete the clusters too |
| `npm run grade` | Grade the clusters from the terminal |

## Stop and clean up

Run these in the `kubekeepr-simulator` folder.

Stop the exam desktop and keep the clusters:

```bash
npm run exam:down
```

To delete the clusters too:

```bash
npm run exam:down -- --clusters
```

For [local clusters](docs/local-clusters.md), delete them with `npm run local:down`. If you started them with minikube, use `npm run local:down -- --provider minikube`.

The installer and `npm run dev` start the web app in the foreground on <http://localhost:8080>. Stop it with Ctrl+C in that terminal.

To remove everything, delete the clusters first, then the folder. If you used minikube, run `npm run local:down -- --provider minikube` as well.

```bash
npm run exam:down -- --clusters
cd ..
rm -rf kubekeepr-simulator
```

The desktop password and SSH keys live in `local/exam/` inside that folder. Docker still has the images the lab built or pulled: `ckne-exam-desktop` and `ckne-exam-host` (built), `ubuntu:noble` (pulled by those builds), and `kindest/node` (pulled by kind; the tag depends on your kind version).

```bash
docker image rm ckne-exam-desktop ckne-exam-host ubuntu:noble
docker image ls kindest/node
docker image rm kindest/node:TAG
```

Replace `TAG` with the tag from `docker image ls`.

## Documentation

**Using the lab**

- [Exam desktop](docs/exam-desktop.md): connecting, copy and paste, resetting, troubleshooting
- [Local clusters](docs/local-clusters.md): kind and minikube, grading, what gets installed

**Contributing**

- [Contributing guide](CONTRIBUTING.md): development setup, tests and CI
- [Design principles](docs/design-principles.md) and [project goals](docs/project-goals.md)
- [CI runners](docs/ci-runners.md): where CI runs, and fork pull requests

## Disclaimer

KubeKeepr is not affiliated with the CNCF or the Linux Foundation. Kubernetes, CKNE, CKA, CKAD, CKS and related names are trademarks of their owners. Passing here does not guarantee passing any exam. CKNE tasks are original scenarios based on the public CKNE curriculum, not questions from the real exam.

## License

[Apache License 2.0](LICENSE)
