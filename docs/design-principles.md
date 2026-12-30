Approved by the maintainer on 2026-12-29. Change deliberately: note the date, old wording and reason.

# Design principles

Earlier principles win when two conflict. Past wording is under [Changes](#changes).

1. **Exam fidelity over convenience.** Tasks have to match real CKNE objectives and how Kubernetes really behaves. The cost is more CRDs and harder tasks. Example: the podcidr task was moved to CiliumNode spec.ipam.podCIDRs, because Node.spec.podCIDR can't be changed on a real cluster.
2. **One grader for every backend.** Grading is a pure function over Kubernetes objects, and the browser sim and local clusters share questions[].grade. The cost is that checks read specs, not live traffic. Example: local mode loads kubectl output into the same World model and doesn't get its own grader.
3. **Runs on a laptop by default.** The defaults stay light: kind, the default CNI, and only the CRDs the tasks need. Heavier stacks are opt-in. The exam desktop adds two containers and is what `scripts/install.sh` sets up by default; `--simulator` skips it, and `local:up` never starts it. The cost is that Cilium, BGP, WireGuard and similar features aren't exercised for real. Example: the first local-mode PR used only CRDs, and real Cilium is a later follow-up.
4. **Never expose cluster data.** Server routes take no input, run only a fixed set of read-only kubectl calls and return only scores. Two exceptions, both only for a browser on the same computer: the exam desktop route returns whether the desktop is up, its loopback port and its generated session password; the documentation route takes one address, accepts only the ones linked from the tasks, and opens it in the desktop's Firefox. All routes are off in production unless CKNE_LOCAL=1 is set. The cost is less debug information in the UI. Example: the local grading route returns only the grade report, never the cluster objects or Secrets.
5. **Prove it on a real cluster.** Unit tests aren't enough to ship. The release gate is a kind end-to-end run that goes from a fresh seed scoring 0/100, to official solutions scoring 100/100, then a reset back to 0. The cost is slower CI. Example: the end-to-end CI suite for local mode.
6. **Subtract before you add.** Keep the code simple and reuse what's already there instead of building new layers. The cost is that some features land later. Example: reusing the World model instead of a separate cluster abstraction.
7. **Maintainer merges, community welcome.** Every change goes through a PR, and the maintainer merges and publishes. Contributor replies are drafted for the maintainer to post, kind and specific. The cost is that maintainer bandwidth limits throughput. Example: agent-opened PRs are never merged automatically.

## Changes

### 2026-12-30: documentation links

- **Principle 4.** Old wording: "One exception: the exam desktop route returns whether the desktop is up, its loopback port and its generated session password, and only to a browser on the same computer. Both routes are off in production unless CKNE_LOCAL=1 is set." Reason: a documentation link above a task opens in the desktop's Firefox, as in the exam (principle 1), so the server has to know which page. The route returns no cluster data.

### 2026-12-30: exam desktop by default

- **Principle 3.** Old wording: "Heavier stacks are opt-in, including the exam desktop, which adds two containers and is started separately." Reason: the exam desktop is the main exam mode, so the installer in the README leads with it. The browser simulator still needs only Node, and `local:up` is unchanged.

### 2026-12-29: exam desktop

- **Principle 3.** Old wording: "Heavier stacks are opt-in." Reason: exam fidelity (principle 1) needs a remote desktop, and it must not make `local:up` or the browser simulator heavier.
- **Principle 4.** Old wording: "Server routes take no input, run only a fixed set of read-only kubectl calls and return only scores. Local grading is off in production unless CKNE_LOCAL=1 is set." Reason: the browser needs the port and password to open the desktop. The route takes no input and still returns no cluster data.
