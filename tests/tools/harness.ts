/**
 * Render-test harness for the free tools. Renders a tool component with Astro's container,
 * fed by the toolPage document in src/data/tools/cms/<slug>.json, so tools are tested
 * without Sanity. Run with: npx vitest run --config tests/tools/vitest.config.ts
 *
 *   const html = await renderTool("zip-demand");             // component from the registry
 *   const html = await renderComponent(StatRow, { items, missing: "No estimate" });
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { assertToolPage, type ToolPage } from "../../src/lib/tools/content";
import { toolFor } from "../../src/lib/tools/registry";

export const CMS_DIR = fileURLToPath(new URL("../../src/data/tools/cms/", import.meta.url));

/** A toolPage document from <dir>/<slug>.json, validated as the build validates Sanity's. */
export function fixture(slug: string, dir = CMS_DIR): ToolPage {
  return assertToolPage(JSON.parse(readFileSync(path.join(dir, `${slug}.json`), "utf8")));
}

let container: Promise<AstroContainer> | undefined;
const getContainer = () => (container ??= AstroContainer.create());

/** Any component, with props, to an HTML string (without the dev-only source-location attributes). */
export async function renderComponent(component: any, props: Record<string, unknown> = {}, slots: Record<string, string> = {}): Promise<string> {
  const html = await (await getContainer()).renderToString(component, { props, slots });
  return html.replace(/ data-astro-source-(?:file|loc)="[^"]*"/g, "");
}

/**
 * A tool page's tool component, as the route renders it. Pass a slug (fixture from
 * src/data/tools/cms/) or a document; `component` overrides the registry lookup.
 */
export async function renderTool(page: string | ToolPage, { component, dir }: { component?: any; dir?: string } = {}): Promise<string> {
  const doc = typeof page === "string" ? fixture(page, dir) : assertToolPage(page);
  return renderComponent(component ?? (await toolFor(doc)), { doc });
}

/** Text content of HTML, with tags removed and whitespace collapsed, for copy assertions. */
export const textOf = (html: string) => html.replace(/<script[^]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
