import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { workstationFiles } from "../../sim/seed.ts";

export const LOCAL_WORKSPACE = "local/workspace";

export function projectRoot(): string {
  return fileURLToPath(new URL("../../../../", import.meta.url));
}

/** Write simulator /opt/course files under local/workspace/opt/course. */
export function materializeWorkspace(root = projectRoot()): string[] {
  const written: string[] = [];
  for (const [absolute, body] of Object.entries(workstationFiles())) {
    const dest = join(root, LOCAL_WORKSPACE, absolute.replace(/^\//, ""));
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, body);
    written.push(dest);
  }
  return written;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = materializeWorkspace();
  console.log(`Wrote ${files.length} evidence files under ${LOCAL_WORKSPACE}/opt/course`);
}
