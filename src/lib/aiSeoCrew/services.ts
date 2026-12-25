import { createClient } from "@sanity/client";
import { captureServerError } from "../analytics/server";
import type { Ask, Search } from "./ai";
import type { Deps } from "./save";

const PROJECT = { projectId: "089yj83f", dataset: "production", useCdn: false } as const;
/** The Studio's schema, stored in the dataset each time the Studio is deployed. */
const SCHEMA_ID = "_.schemas.maryland-insights";

/** Sanity's Agent Actions, only offered on its preview API version (https://www.sanity.io/docs/agent-actions). */
const preview = (token: string) => createClient({ ...PROJECT, apiVersion: "vX", token, timeout: 120_000 });

export function sanityAi(token: string): { ask: Ask; describe: Deps["describe"] } {
  const { action } = preview(token).agent;
  return {
    ask: async (instruction, instructionParams) => action.prompt({ instruction, instructionParams, format: "json", temperature: 0 }),
    describe: async (documentId) => {
      const doc: any = await action.transform({
        schemaId: SCHEMA_ID, documentId, noWrite: true,
        instruction: "Say what this picture shows, for someone who cannot see it, in one plain sentence of at most 150 characters. Include any words written in it. Do not start with 'Image of'.",
        target: { path: ["image", "alt"], operation: { type: "image-description" } },
      });
      return doc?.image?.alt ?? "";
    },
  };
}

/** Keenable, the provider docs/LOOKUPS.md picks for web search. */
export const webSearch = (key: string): Search => async (query) => {
  const res = await fetch("https://api.keenable.ai/v1/search", {
    method: "POST",
    headers: { "X-API-Key": key, "Content-Type": "application/json" },
    // An operator such as site: would hide news about a change, so only the words are searched.
    body: JSON.stringify({ query: query.replace(/\b(?:site|inurl|intitle):\S+/gi, "").trim(), max_results: 6, snippet_max_length: 1500 }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Web search answered ${res.status}.`);
  const { results } = (await res.json()) as any;
  if (!Array.isArray(results)) throw new Error("Web search answered in an unexpected form.");
  return results.map((r: any) => ({ url: String(r.url), title: String(r.title ?? ""), text: String(r.snippet ?? ""), ...(r.published_at && { published: String(r.published_at).slice(0, 10) }) }));
};

export const services = (token: string, searchKey: string): Deps => ({
  sanity: createClient({ ...PROJECT, apiVersion: "2026-01-01", perspective: "raw", token }),
  ...sanityAi(token),
  search: webSearch(searchKey),
  report: (error, step) => {
    console.error(`[ai-seo-crew] ${step}: ${(error as Error)?.message}`);
    captureServerError(error, { route: "/api/ai-seo-crew", step });
  },
});
