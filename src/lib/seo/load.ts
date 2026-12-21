import { sanityClient } from "@/lib/sanity/client";
import { imageExists } from "./files.mjs";
import { plainify } from "@/lib/utils/plainify.mjs";
import { ALL_QUERY, ONE_QUERY, brandTitle, overrideId } from "./contract.mjs";
import type { buildHead } from "./graph.mjs";
import { pageTypesOf, resolveAll } from "./resolve.mjs";
import { formatProblems, validateSite } from "./validate.mjs";

type Head = ReturnType<typeof buildHead>;

// One read for the whole build, however many pages there are.
let build: Promise<{ site: any; byId: Map<string, any> }> | undefined;
const loadBuild = () =>
  (build ??= (async () => {
    const data = await sanityClient.fetch(ALL_QUERY);
    const { stop, pages } = resolveAll(data, { toText: plainify, fileExists: imageExists });
    if (stop.length) throw new Error(`Site-wide SEO problems:\n${formatProblems(stop)}`);
    return { site: data.site, byId: new Map(pages.map((p: any) => [p.doc._id, p])) };
  })());

/** Last resort for a per-request page when site-wide data is broken: keep the page up, unindexed markup off. */
const plain = (doc: any, override: any, site: any): Head => ({
  title: [override?.title, doc?.title, doc?.header_?.title, doc?.hero_?.title, site?.seo?.website?.name].find((v) => typeof v === "string" && v.trim()) ?? "Page",
  description: [override?.description, doc?.description, doc?.header_?.description].find((v) => typeof v === "string" && v.trim()),
  canonical: undefined, noindex: override?.noindex != null && override.noindex !== false, dateModified: undefined, ogTitle: undefined, ogDescription: undefined, ogImage: undefined, graph: [],
}) as unknown as Head;

export async function loadSeo(id: string, prerendered: boolean): Promise<Head> {
  if (prerendered) {
    const { site, byId } = await loadBuild();
    const page = byId.get(id);
    if (!page) throw new Error(`${id} is not a known page. Add its type to ROUTES in src/lib/seo/contract.mjs.`);
    return page.head;
  }
  // A per-request page is worked out with the whole site, as a build does, so it gets the same
  // markup: its content's last-change date (from its sections and list entries) and, on a list page,
  // the items it lists.
  try {
    const data = await sanityClient.fetch(ALL_QUERY);
    const stop = validateSite(data.site, { pageTypes: pageTypesOf(data.pages) });
    if (stop.length) throw new Error(`\n${formatProblems(stop)}`);
    const { pages } = resolveAll(data, { toText: plainify });
    const page = pages.find((p: any) => p.doc._id === id);
    if (!page) throw new Error(`${id} is not a published page of a type in ROUTES`);
    if (page.problems.length) console.warn(`SEO data for ${id}:\n${formatProblems(page.problems)}`);
    return page.head;
  } catch (error) {
    console.error(`SEO data for ${id}: ${(error as Error).message}`);
    const { site, pages, overrides } = await sanityClient.fetch(ONE_QUERY, { id, seoId: overrideId(id) }).catch(() => ({ site: undefined, pages: [], overrides: [] }));
    return plain(pages?.[0], overrides?.[0], site);
  }
}

/** Every page on the site, for the social cards. */
export async function loadAllSeo(): Promise<{ route: string; head: Head }[]> {
  const { byId } = await loadBuild();
  return [...byId.values()].filter((p) => p.route).map((p) => ({ route: p.route, head: p.head }));
}

export async function loadNotFoundSeo(): Promise<Head> {
  const { site } = await loadBuild();
  const { notFoundDescription: description } = site.seo;
  const title = brandTitle(site.seo.notFoundTitle, site.seo.website.name);
  return { title, description, canonical: undefined, noindex: true, dateModified: undefined, ogTitle: title, ogDescription: description, ogImage: undefined, graph: [] } as unknown as Head;
}
