import { pathToFileURL } from "node:url";
import { labNamespaces, parseClusterArg, seedManifest } from "./manifests.ts";

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const context = parseClusterArg(process.argv[2]);
    if (process.argv[3] === "--namespaces") {
      process.stdout.write(`${labNamespaces(context).join("\n")}\n`);
    } else {
      process.stdout.write(seedManifest(context));
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : "emit-seed failed");
    process.exit(2);
  }
}
