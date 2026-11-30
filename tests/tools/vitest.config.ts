// Vitest for the free tools: Astro's own Vite setup (so .astro components compile and the
// @/ aliases resolve) without loading astro.config.mjs, which reads Sanity at startup.
// Run: npx vitest run --config tests/tools/vitest.config.ts
// Tool specs are named tests/tools/**/*.tools.ts, not *.spec.ts, so the repo's plain `vitest run`
// (no config, no @/ alias, no .astro compiler) does not pick them up.
import { fileURLToPath } from "node:url";
import { getViteConfig } from "astro/config";

const root = fileURLToPath(new URL("../..", import.meta.url));

export default getViteConfig(
  { root, test: { include: ["tests/tools/**/*.tools.ts"], environment: "node" } } as any,
  { root, configFile: false, logLevel: "error" },
);
