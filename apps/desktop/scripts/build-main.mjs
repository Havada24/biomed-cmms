import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, "..");

const common = {
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  sourcemap: false,
  external: ["electron"],
  logLevel: "info",
};

await build({
  ...common,
  entryPoints: [path.join(appDir, "src", "main.ts")],
  outfile: path.join(appDir, "dist", "main.cjs"),
});

await build({
  ...common,
  entryPoints: [path.join(appDir, "src", "preload.ts")],
  outfile: path.join(appDir, "dist", "preload.cjs"),
});
