// Bundles each api/*.ts file into a Vercel Build Output function. Run by deploy.mjs after `pnpm build`.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const functions = ["sync", "mcp", "oauth-protected-resource", "delete-accounts"];
for (const name of functions) {
  const out = `.vercel/output/functions/api/${name}.func`;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  await build({
    entryPoints: [`api/${name}.ts`],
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
}
