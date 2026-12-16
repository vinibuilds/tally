// Bundles api/sync.ts into a Vercel Build Output function. Run by deploy.mjs after `pnpm build`.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const out = ".vercel/output/functions/api/sync.func";
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
await build({
  entryPoints: ["api/sync.ts"],
  outfile: `${out}/index.mjs`,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  external: ["pg-native"],
  // pg and jose load CommonJS helpers at run time.
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
});
writeFileSync(
  `${out}/.vc-config.json`,
  JSON.stringify({ runtime: "nodejs22.x", handler: "index.mjs", launcherType: "Nodejs" }),
);
console.log(`API function bundled in ${out}`);
