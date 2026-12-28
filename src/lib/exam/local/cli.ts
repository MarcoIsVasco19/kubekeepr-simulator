import { pathToFileURL } from "node:url";
import { formatReport, gradeWorld } from "./grade.ts";
import { loadWorldFromKubectl } from "./kubectl.server.ts";

export async function gradeLocalClusters(): Promise<number> {
  const world = await loadWorldFromKubectl();
  const report = gradeWorld(world);
  console.log(formatReport(report));
  return report.passed ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  gradeLocalClusters()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : "grade failed");
      process.exitCode = 2;
    });
}
