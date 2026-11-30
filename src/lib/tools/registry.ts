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
import { docName, type ToolPage } from "./content";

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

// A tool whose design puts controls in the opening section ships its own Hero.astro beside its
// Tool.astro; the route renders it in place of the shared ToolHero, with the same { doc }. It must
// render the page's <h1> from the heroTitle copy. Tools without one keep the shared hero.
const heroFiles = import.meta.glob<{ default: Component }>("/src/layouts/components/tools/*/Hero.astro");
// keyTools reads the folder name from a ".../<tool>/Tool.astro" path.
const ownHeroes = keyTools(Object.fromEntries(Object.entries(heroFiles).map(([path, load]) => [path.replace(/Hero\.astro$/, "Tool.astro"), load])));

/** The tool's own hero component, or null when the page uses the shared ToolHero. */
export async function heroFor(doc: Doc): Promise<Component | null> {
  const load = ownHeroes.get(doc.tool);
  return load ? (await load()).default : null;
}
