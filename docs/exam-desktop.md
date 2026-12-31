# Exam desktop

The mode closest to the real exam: tasks on the left, a remote Linux desktop on the right, and SSH to the host where you solve them.

To set it up, follow the [quick start](../README.md#quick-start). If the app is already installed, run `npm run exam:up`, then `npm run dev`, and choose **Exam desktop**.

## Connect to the exam host

The desktop machine is called `base`. It has a terminal, Firefox, VSCodium and a text editor, but no kubectl. Each task names a host, so open the terminal and connect first:

```bash
ssh ckne1
kubectl config use-context cluster1
k get nodes
```

`ckne1` has kubectl with the `k` alias and completion, yq, jq, curl, wget, man, vim and nano. `sudo -i` works. Evidence files are under `/opt/course`.

## Work in the desktop

- **Copy and paste:** click a command in the task to put it on the desktop's clipboard. Paste with `Ctrl+Shift+V` in the terminal and `Ctrl+V` elsewhere.
- **Documentation:** each task lists its namespace and concepts above the question. Click one to open its page in the desktop's Firefox. Firefox opens only the documentation the lab allows. Treat that as an exam rule, not as a security boundary.

## Start, reset and stop

| Command | What it does |
| --- | --- |
| `npm run exam:up` | Starts everything. Safe to repeat: finished clusters keep their state. |
| `npm run exam:reset` | Restores the broken lab and gives you a clean desktop. |
| `npm run exam:down` | Stops the desktop and keeps the clusters. |
| `npm run exam:down -- --clusters` | Also deletes both clusters. |

To stop the app or remove the lab, see [Stop and clean up](../README.md#stop-and-clean-up).

Starting a session in the page does not reset the clusters. Run `npm run exam:reset` before a new attempt.

## Security

- The desktop listens on `127.0.0.1` only, and the page gives its password only to a browser on the same computer.
- The first `exam:up` generates the password and SSH keys in `local/exam/`, which git ignores. `exam:reset` replaces them.
- The desktop has no route to the clusters. Only `ckne1` does.

## Troubleshooting

| Message or problem | What to do |
| --- | --- |
| `Docker is not running` | Start Docker and run the command again. |
| `warning: Docker has … MiB of memory` | Give Docker about 8 GB. |
| `Port 8080 is in use` | The app may already be running at <http://localhost:8080>. Otherwise stop what uses that port. |
| Port 6901 is taken | Pick another port: `CKNE_DESKTOP_PORT=6902 npm run exam:up`. Use the same variable with `exam:reset`. |
| `kubectl context cluster1 exists, but there is no kind cluster cluster1` | That context belongs to something else. Rename or delete it first; the lab will not touch it. |
| `kind cluster cluster1 is incomplete` | Run `npm run exam:down -- --clusters`, then `npm run exam:up`. |
| The app says it needs a wider window | Make the browser window at least 900 pixels wide. |
| `building the desktop images failed` | Read `local/exam/build.log`. |

## Origin

This mode was written from scratch on open-source parts (XFCE, TigerVNC, noVNC, kind). It contains no code or questions from killer.sh or CK-X.
