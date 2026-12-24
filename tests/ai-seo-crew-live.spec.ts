// Runs the webhook's AI steps for real on three articles AI SEO Crew wrote, two with a known mistake:
//   AI_SEO_CREW_LIVE=1 SANITY_WRITE_TOKEN=... KEENABLE_API_KEY=... npx vitest run tests/ai-seo-crew-live.spec.ts
// Costs a few Sanity AI credits and stores nothing. Skipped in the normal test run, which has no keys.
import { describe, expect, it } from "vitest";
import { type Ask, type Search, checkClaims, fillParts, readPost } from "../src/lib/aiSeoCrew/ai";
import { readDelivery } from "../src/lib/aiSeoCrew/delivery";
import { bodyText, today } from "../src/lib/aiSeoCrew/mapping";
import { save } from "../src/lib/aiSeoCrew/save";
import { services } from "../src/lib/aiSeoCrew/services";
import calls from "./fixtures/ai-seo-crew/calls.json";
import plumbing from "./fixtures/ai-seo-crew/plumbing.json";
import suspension from "./fixtures/ai-seo-crew/suspension.json";

const live = process.env.AI_SEO_CREW_LIVE === "1";

describe.skipIf(!live)("AI SEO Crew webhook, live", () => {
  const deps = live ? services(process.env.SANITY_WRITE_TOKEN!, process.env.KEENABLE_API_KEY!) : (null as never);

  // The prompts must never mention these two mistakes. "plumbing" has no known one: read what it flags.
  it.each([["calls", calls, /for the keyword in this article/i], ["suspension", suspension, /60[ -]minute/i], ["plumbing", plumbing, null]])("%s: fills the gaps and flags the known mistake", async (name, payload, mistake) => {
    const log: unknown[] = [];
    const ask: Ask = async (instruction, params) => { const answer = await deps.ask(instruction, params); log.push({ answer }); return answer; };
    const search: Search = async (query) => { const hits = await deps.search(query); log.push({ query, hits: hits.map((h) => ({ ...h, text: h.text.slice(0, 300) })) }); return hits; };
    const d = readDelivery(payload);
    const context = await deps.sanity.fetch(`{"categories": *[_type == "blogCategory" && !(_id in path("drafts.**"))]{_id, title}, "seoTitles": *[_type == "pageSeo"].title}`);
    const started = Date.now();
    try {
      const { flags, claims } = await readPost(ask, { title: d.title, text: bodyText(d.body) });
      const wrong = await checkClaims(ask, search, claims, today());
      const { faqs } = await fillParts(ask, d, context, wrong);
      log.push({ flags, wrong });
      if (!mistake) return;
      expect([...flags, ...wrong].some((f) => mistake.test(f.sentence ?? ""))).toBe(true);
      expect(faqs.filter((f) => mistake.test(f.answer))).toEqual([]);
    } finally {
      console.log(JSON.stringify({ name, seconds: (Date.now() - started) / 1000, log }, null, 2));
    }
  }, 280_000);

  it("describes a cover", async () => {
    const id = await deps.sanity.fetch(`*[_type == "blogPost" && !(_id in path("drafts.**")) && defined(image.asset)][0]._id`);
    const alt = await deps.describe(id);
    console.log(id, alt);
    expect(alt.length).toBeGreaterThan(10);
  }, 120_000);

  it("may write a post and its SEO record (dry run)", async () => {
    expect(await save(deps, readDelivery({ ...calls, test: true }))).toMatchObject({ saved: "test" });
  }, 60_000);
});
