# Free tools: content to load into Sanity

Everything a visitor reads on a tool page (`/tools/<slug>`) comes from one Sanity document of type `toolPage`. The site code holds logic and figures only. This folder holds that content, ready to load into the public dataset (project `089yj83f`, dataset `production`), and the test fixtures the tools render from.

Files:

| File | What it is |
|---|---|
| `<slug>.json` | One tool's `toolPage` document, exactly as it goes into Sanity. Added by each tool's own agent. Also the fixture `tests/tools/harness.ts` renders, so tests and the live page read the same words. |
| `<slug>.card.json` | That tool's card on the `/tools` page: one `integration` document (shape in `tools-grid-cards.json`). |
| `seo-site-default.json` | The entry to append to `seo-site.defaults` for `docType: "toolPage"`. Goes live together with the `ROUTES` line (load step 4), never alone. |
| `tools-grid-cards.json` | How the cards are attached to the live `toolsGrid` document. |
| `seo-overrides.json` | One `pageSeo` document per tool page (`seo-toolPage-<slug>`): the search title, led by the tool's main search phrase, used exactly as written (at most 60 characters). The page's own `title` is the tool's name, which also names its `WebApplication` structured data. Load these with the tool pages. |

## Load order

1. Add the `toolPage` schema below to the studio and deploy it.
2. Create each `<slug>.json` document as written (keep `_id`, `_key`s and `copy` order). Harmless on its own: the site lists only page types that are in `ROUTES`, and `toolPage` is not there yet.
3. Create each `<slug>.card.json` document, but do not attach the cards yet. `src/pages/tools.astro` (outside the tools folders) first needs two code changes: it opens every card link with `target="_blank"` and prints the hard-coded words `Visit {title}` on the button. Internal `/tools/<slug>` links should open in the same tab, and the button words should come from the `toolsGrid` document.
4. Switch on the route. The `seo-site` entry and the `ROUTES` line depend on each other, and **any build between the two fails** (the live site stays on its last good deployment):
   - with the `ROUTES` line but no entry: `seo-site.defaults has no entry for toolPage`;
   - with the entry but no `ROUTES` line: `seo-site.defaults[12].docType: "toolPage" must be one of: ...` (checked against the live `seo-site` on 2026-11-30).

   So prepare the code change first, without pushing it:
   - add `toolPage: "/tools/{slug}",` to `ROUTES` in `src/lib/seo/contract.mjs` (after `servicePage`) and run `npm run seo:docs` so `docs/SEO.md` stays in sync;
   - in `tests/seo-contract.spec.ts`, change `expect(r.pages.length).toBe(512)` to `expect(r.pages.length).toBe(500 + Object.keys(ROUTES).length)` (that test builds one page per route plus 500).

   Then append `seo-site-default.json`'s `entry` to the `defaults` array of the `seo-site` document and push the code change straight after. Check with `npm run seo:check` (no site-wide problems) and `npx vitest run tests/seo-contract.spec.ts`.
5. Attach the cards: append each card's reference to `toolsGrid.tools` as `tools-grid-cards.json` says.
6. Rebuild. Each published `toolPage` becomes a prerendered page at `/tools/<slug.current>`. With no `toolPage` documents the build is still clean and makes no tool pages.

Until step 4, `tests/seo-contract.spec.ts > every page route is in ROUTES` fails, because it finds the `/tools/{slug}` route file and no `ROUTES` entry for it. That is expected; holding the `ROUTES` line back keeps `yarn build`, `astro dev` and `astro check` working in the meantime.

The build validates every document (`src/lib/tools/content.ts`): a missing copy key, a bad `tool` name or a malformed list fails the build with the problems listed, instead of shipping a page with blanks.

## The `toolPage` schema

Add to the studio's schema types. It reuses the studio's existing `faqItem` object (the one `servicePage.faqs` uses), so FAQ answers get FAQ structured data automatically.

```ts
import { defineArrayMember, defineField, defineType } from "sanity";

const KEY = /^[a-z][A-Za-z0-9]*(?:\.[a-z][A-Za-z0-9]*)*$/;

export const toolPage = defineType({
  name: "toolPage",
  title: "Tool page",
  type: "document",
  fields: [
    defineField({
      name: "title",
      title: "Title",
      type: "string",
      description: "The tool's name. Search titles add \" | Maryland Insights\", so keep it to 40 characters.",
      validation: (r) => r.required().max(40),
    }),
    defineField({
      name: "slug",
      title: "Address",
      type: "slug",
      description: "The page lives at /tools/<slug>. Lowercase words joined by hyphens. Must match the file name in src/data/tools/cms/.",
      options: { source: "title", maxLength: 96 },
      validation: (r) =>
        r.required().custom((s: { current?: string } | undefined) =>
          /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s?.current ?? "") ? true : "Lowercase letters, digits and single hyphens only."),
    }),
    defineField({
      name: "tool",
      title: "Tool component",
      type: "string",
      description: "Which tool renders this page: the folder name under src/layouts/components/tools/. Set by developers; an unknown name fails the build.",
      validation: (r) => r.required().regex(/^[a-z0-9-]+$/, { name: "folder name" }),
    }),
    defineField({
      name: "description",
      title: "Description",
      type: "text",
      rows: 3,
      description: "One or two plain sentences for search results and shared links (70 to 160 characters). Not shown on the page.",
      validation: (r) => r.required().min(70).max(160),
    }),
    defineField({
      name: "copy",
      title: "Page copy",
      type: "array",
      description: "Every word on the page, by key. Developers name the keys; editors change the values. {tokens} in braces are filled with live figures; keep them exactly as written.",
      of: [
        defineArrayMember({
          name: "copyEntry",
          title: "Copy",
          type: "object",
          fields: [
            defineField({ name: "key", title: "Key", type: "string", validation: (r) => r.required().regex(KEY, { name: "camelCase key" }) }),
            defineField({ name: "value", title: "Text", type: "text", rows: 2, validation: (r) => r.required() }),
          ],
          preview: { select: { title: "key", subtitle: "value" } },
        }),
      ],
      validation: (r) =>
        r.required().min(1).custom((items: Array<{ key?: string }> | undefined) => {
          const keys = (items ?? []).map((i) => i.key);
          const twice = keys.filter((k, i) => k && keys.indexOf(k) !== i);
          return twice.length ? `Keys used twice: ${[...new Set(twice)].join(", ")}` : true;
        }),
    }),
    defineField({
      name: "sources",
      title: "Sources",
      type: "array",
      description: "Official pages that back the facts in this copy (dates, percentages, program rules). Shown under the tool. Data-set sources are added by the code.",
      of: [
        defineArrayMember({
          name: "sourceRef",
          title: "Source",
          type: "object",
          fields: [
            defineField({ name: "label", title: "Label", type: "string", validation: (r) => r.required().max(120) }),
            defineField({ name: "url", title: "URL", type: "url", validation: (r) => r.required().uri({ scheme: ["https"] }) }),
          ],
          preview: { select: { title: "label", subtitle: "url" } },
        }),
      ],
    }),
    defineField({
      name: "faqs",
      title: "FAQs",
      type: "array",
      description: "Questions shown at the foot of the page and marked up for search. Needs the faqTitle copy key; the search box words are the site's own (site settings, ui.faqs).",
      of: [defineArrayMember({ type: "faqItem" })],
      validation: (r) =>
        r.custom((items: Array<{ question?: string; answer?: string }> | undefined) =>
          (items ?? []).every((i) => i.question?.trim() && i.answer?.trim()) ? true : "Every FAQ needs a question and an answer."),
    }),
  ],
  preview: { select: { title: "title", subtitle: "slug.current" } },
});
```

Register `toolPage` in the studio's desk structure next to `servicePage`. SEO overrides for a tool page work like any other page: an optional `seo-<page _id>` document (see `docs/SEO.md`).

## Copy keys

Keys are camelCase (`heroTitle`, `zipTable.empty` is also allowed). The route reads these for every tool page:

| Key | Required | Used as |
|---|---|---|
| `heroTitle` | yes | The page's `<h1>`. |
| `heroLead` | yes | The paragraph under it. |
| `heroEyebrow` | no | Small line above the headline. |
| `heroMark` | no | Words inside `heroTitle` to set on the gold block. Must appear in `heroTitle` exactly. |
| `faqTitle` | when `faqs` is not empty | FAQ heading. The search placeholder, no-match message and clear button are the site-wide words in site settings (`ui.faqs`), as on the blog. |

None of these keys may contain a `{token}`; one would fail the build. Every other key belongs to the tool and is listed in its `Tool.astro` (`copy(doc, [...])`). A `{token}` in a value is replaced with a live figure; the code declares which tokens each key may use, and any other token fails the build. Every item in `copy`, `sources` and `faqs` needs a `_key` unique within its list; the build checks this too.

## Facts in copy

Figures never go in copy: they come from `src/lib/tools/data.ts` or a live API. A fact stated in words (a deadline, a percentage, a program rule) must be checked against the official page when the document is written, and that page listed in `sources`. Anything that could not be checked is left out.

## Conventions for tool agents

- Your page document is `src/data/tools/cms/<slug>.json`; `tool` is your folder name under `src/layouts/components/tools/`; `_id` is `toolPage-<slug>`. Every list item has a unique `_key`.
- Your card is `src/data/tools/cms/<slug>.card.json` with `_id` `integration-tool-<slug>` and `link` `/tools/<slug>`.
- Do not edit another tool's files or the shared files in this folder.
- Render-test with `renderTool("<slug>")` from `tests/tools/harness.ts`; it validates your document the same way the build does. Name test files `tests/tools/<slug>/*.tools.ts` (not `*.spec.ts`) and run them with `npx vitest run --config tests/tools/vitest.config.ts`; the repo's plain `vitest run` has no `@/` alias or `.astro` compiler and skips them by design.
- Declare tokens for every key you show as-is too (`tokens: { title: [] }`), so an editor's stray `{year}` fails the build instead of reaching visitors. A tokens entry for a key you did not request throws.
- Shared styling lives in `src/styles/tools.css` (the `.tl-*` classes and tokens: fields, forms, errors, badges, results lines, rules lists, busy dimming). Use those before writing your own. Your tool's own rules go in its `Tool.astro`, every selector under your tool's root class (`.zdr …`), so they hold even when Astro bundles one tool's CSS onto other tool pages, and deleting your folder leaves no dead CSS in `tools.css`. Use the `.tl` color tokens (`var(--white)`, `var(--on-ink-mut)`, ...), never raw hex.
- County data in the browser: give your tool root `aria-busy="false"`, then `watchCountyData(root, { onData, status })` from `src/lib/tools/client.ts`. It starts with a shared `?county=` link, never repeats a county, ignores an earlier county that answers late, and drives the `ToolStatus` loading and error states (their copy may use `{county}`, the county's name). Prerendered figures for the default county are dimmed while the picked one loads; StatRow and BarList keep fixed row heights so the swap does not shift the page.
- ZIPs in `/tools/data/<fips>.json` include every ZIP with land in the county. `partial: true` marks one whose land is mostly in another county (`county` names it); show it as such, or filter with `zips.filter((z) => !z.partial)`. A ZIP's `sales` median and count cover the whole ZIP Code, every county's sales included; `sales.jurs` names the county that recorded most of them, which for a few border ZIPs is not `county`.
- Derived figures have one rule each, in `src/lib/tools/measures.ts` (browser-safe; `data.ts` re-exports it): `pre1980Share`, `ownerShare`, `firmsFor`, and `formatIncome`, the only way to print a median income (it honours the Census Bureau's top and bottom codes). Script helpers for table cells, field errors and the clipboard are `cell`, `setFieldError` and `copyText` in `client.ts`; copy helpers (`tradeKey`, `pick`, `docName`, `copyList`, `copyLink`) are in `content.ts`.

## Structured data

The `toolPage` entry in `seo-site-default.json` includes `schemaWebApplication` (`applicationCategory: BusinessApplication`): each tool page publishes a free `WebApplication` (price 0, `isAccessibleForFree`, published by the organization), named by the page's own title. If the live `seo-site` already has a `toolPage` entry, add that one item to its `jsonLd` list when the tool pages load. No ratings or reviews are ever added.
