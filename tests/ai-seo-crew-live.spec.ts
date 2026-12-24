// Runs the webhook's AI steps for real on two articles AI SEO Crew wrote with known mistakes in them:
//   AI_SEO_CREW_LIVE=1 SANITY_WRITE_TOKEN=... KEENABLE_API_KEY=... npx vitest run tests/ai-seo-crew-live.spec.ts
// Costs a few Sanity AI credits and stores nothing. Skipped in the normal test run, which has no keys.
import { describe, expect, it } from "vitest";
import { type Ask, checkClaims, fillParts, readPost } from "../src/lib/aiSeoCrew/ai";
import { readDelivery } from "../src/lib/aiSeoCrew/delivery";
import { bodyText, today } from "../src/lib/aiSeoCrew/mapping";
import { save } from "../src/lib/aiSeoCrew/save";
import { services } from "../src/lib/aiSeoCrew/services";
import calls from "./fixtures/ai-seo-crew/calls.json";
import suspension from "./fixtures/ai-seo-crew/suspension.json";

const live = process.env.AI_SEO_CREW_LIVE === "1";

describe.skipIf(!live)("AI SEO Crew webhook, live", () => {
  const deps = live ? services(process.env.SANITY_WRITE_TOKEN!, process.env.KEENABLE_API_KEY!) : (null as never);

  it.each([["calls", calls, /for the keyword in this article/i], ["suspension", suspension, /60[ -]minute/i]])("%s: fills the gaps and flags the known mistake", async (name, payload, mistake) => {
    let credits = 0;
    const ask: Ask = (...args) => { credits++; return deps.ask(...args); };
    const d = readDelivery(payload);
    const context = await deps.sanity.fetch(`{"categories": *[_type == "blogCategory" && !(_id in path("drafts.**"))]{_id, title}, "seoTitles": *[_type == "pageSeo"].title}`);
    const started = Date.now();
    const parts = await fillParts(ask, d, context);
    const read = await readPost(ask, { title: d.title, text: [bodyText(d.body), ...parts.faqs.map((f) => `${f.question}\n${f.answer}`)].join("\n") });
    const wrong = await checkClaims(ask, deps.search, read.claims, today());
    console.log(JSON.stringify({ name, credits, seconds: (Date.now() - started) / 1000, parts, ...read, wrong }, null, 2));
    expect([...read.flags, ...wrong].some((f) => mistake.test(f.sentence ?? ""))).toBe(true);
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
