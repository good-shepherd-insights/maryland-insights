# Archived pages and tools

An archived page is kept in the repository for a later rebuild but is **not on the site**: it has no route, is not built, is not in the sitemap or SEO output, and does not appear on `/tools`, even if a Sanity document for it still exists. Its old address returns 404, so search engines drop it.

## How it works

- `ARCHIVED` in `src/lib/seo/pages.mjs` lists each archived address and its archive folder. `pickPages()` refuses a route to any address on that list. Routes, the sitemap, share images and SEO all use `pickPages()`, so none of them can include it. The build prints it under "Pages needing SEO attention" as archived; that is expected.
- `src/pages/tools.astro` drops any tool card whose link is archived.
- The code, copy, tests and images live in `archive/<name>/`, which the build, type check (`tsconfig.json` exclude) and test suites ignore.
- `tests/archive.spec.ts` checks all of this: archived addresses get no route, each has an archive folder with a README that explains how to restore it, and each is listed here.

## Archived

| Address | Folder | Archived | Why | Plan |
|---|---|---|---|---|
| `/tools/mbe-goal-calculator` | `archive/mbe-goal-calculator/` | 2026-12-01 | The useful version is a bigger tool. The old calculator had 24 known problems (no counting rules, an unsourced rounding claim). | Rebuild as an MBE bid-plan checker: the bidder uploads the solicitation PDF, the tool reads the MBE goal and subgoals, checks their plan against the counting rules, and emails it. Full plan and restore steps in the folder's README; research in `mi-research/reports/Maryland MBE program for businesses.md`. |

## When the archive reaches the live site

After the next deploy, the live `/tools/mbe-goal-calculator` page stops existing (404) and its card leaves `/tools`. Its Sanity documents (`toolPage-mbe-goal-calculator`, its tool card) can stay or be unpublished; the site ignores them either way. Removing them from Sanity is a separate step that needs the owner's OK.

## Archiving another page

1. Move its component, lib code, tests, copy JSON and images into `archive/<name>/` with a `README.md` (why, plan, how to restore).
2. Add its address to `ARCHIVED` in `src/lib/seo/pages.mjs` and a row to the table above.
3. Remove its id from `src/lib/crm/auditService.ts` if it had email capture.
4. Run the test suites; `tests/archive.spec.ts` must pass.

## Restoring

Follow the folder's README, then delete its `ARCHIVED` entry and table row.
