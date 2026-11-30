/**
 * Finds the component for each tool page. Every folder under src/layouts/components/tools/
 * with a Tool.astro is a tool, keyed by the folder name, so adding or deleting a tool never
 * edits a shared file. A toolPage whose `tool` names no folder fails the build.
 *
 * The glob is lazy: a page loads only its own tool's module, so an error at the top of one
 * tool's module breaks only that tool's page. Shared styling lives in src/styles/tools.css; a tool's
 * own rules live in its component, every selector under the tool's root class, so they hold wherever
 * the bundler puts them and deleting the folder leaves no dead CSS (src/data/tools/cms/README.md).
 */
import type { ToolPage } from "./content";
import { docName } from "./text";

// Astro component factories are opaque here; the route renders whatever the folder exports.
type Component = (...args: any[]) => any;
type Loader = () => Promise<{ default: Component }>;
type Doc = Pick<ToolPage, "_id" | "tool" | "slug">;

const found = import.meta.glob<{ default: Component }>("/src/layouts/components/tools/*/Tool.astro");

/** Tool key (folder name) to its module loader, from glob results keyed by path. */
export function keyTools(modules: Record<string, Loader>): Map<string, Loader> {
  const out = new Map<string, Loader>();
  for (const [path, load] of Object.entries(modules)) {
    const key = /\/tools\/([^/]+)\/Tool\.astro$/.exec(path)?.[1];
    if (key && key !== "shared") out.set(key, load);
  }
  return out;
}

export const tools = keyTools(found);

/** The component for a page, or a build error naming the tools that exist. */
export async function pickTool(registry: Map<string, Loader>, doc: Doc): Promise<Component> {
  const load = registry.get(doc.tool);
  if (load) return (await load()).default;
  const known = [...registry.keys()].sort();
  throw new Error(
    `${docName(doc)} uses tool "${doc.tool}", but src/layouts/components/tools/${doc.tool}/Tool.astro does not exist. ` +
      `Known tools: ${known.length ? known.join(", ") : "none yet"}.`,
  );
}

export const toolFor = (doc: Doc) => pickTool(tools, doc);
