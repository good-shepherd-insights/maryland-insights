#!/usr/bin/env node
/**
 * Pulls each data source behind the free tools into its own file in src/data/tools/.
 * Sources are independent: refresh one when it publishes a new release. Never runs during `astro build`.
 *
 *   CENSUS_API_KEY=... node scripts/tool-data/run.mjs          # every source
 *   CENSUS_API_KEY=... node scripts/tool-data/run.mjs acs beps # some sources
 *
 * Needs `unzip` (geo) and `pdftotext` from poppler-utils (tax). Behind an HTTPS proxy, set NODE_USE_ENV_PROXY=1.
 */
import { mkdirSync, writeFileSync } from "node:fs";

const SOURCES = ["geo", "acs", "cbp", "sales", "beps", "beps-sites", "tax"];
const OUT = new URL("../../src/data/tools/", import.meta.url);

const wanted = process.argv.slice(2);
const unknown = wanted.filter((s) => !SOURCES.includes(s));
if (unknown.length) throw new Error(`Unknown source: ${unknown.join(", ")}. Sources: ${SOURCES.join(", ")}`);

mkdirSync(OUT, { recursive: true });
for (const name of wanted.length ? wanted : SOURCES) {
  const { meta, pull } = await import(`./sources/${name}.mjs`);
  process.stdout.write(`${name}… `);
  const data = await pull();
  const source = { ...meta, fetched: new Date().toISOString().slice(0, 10) };
  writeFileSync(new URL(`${name}.json`, OUT), JSON.stringify({ source, data }) + "\n");
  console.log("written");
}
