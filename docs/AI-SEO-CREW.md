# AI SEO Crew webhook

[AI SEO Crew](https://www.aiseocrew.com) writes articles and sends each one to `POST /api/ai-seo-crew`. It becomes a blog post **draft** in Sanity with its SEO record. Nothing here publishes a post; a person does that in the Studio.

## Connecting it

In AI SEO Crew's connect step:

| Field | Value |
|---|---|
| Endpoint URL | `https://marylandinsights.com/api/ai-seo-crew` (no `www`: that address redirects, and a redirected POST is lost) |
| Blog address | `https://marylandinsights.com/blog` |

Production needs three variables in Vercel:

| Variable | What |
|---|---|
| `AI_SEO_CREW_SECRET` | The signing secret AI SEO Crew shows in its connect step |
| `SANITY_WRITE_TOKEN` | A Sanity project token of its own with the Editor role. Never the Studio deploy token |
| `KEENABLE_API_KEY` | Web search for the fact check (docs/LOOKUPS.md) |

## What each field becomes

| They send | The post gets |
|---|---|
| `title`, `slug` | Title and slug |
| `excerpt`, or `metaDescription` without one | Summary |
| `markdown` | Body. A copy of the title or cover at the top is left out, each table row becomes a bullet with its column names, and links to this site become paths |
| `faq`, and an FAQ section in `markdown` | FAQs, each question once. `faq` is a list of `{question, answer}`; their test sends it empty, so any other form answers 422 with its field names |
| `image` | Cover. Its alt text is theirs, or a description of the picture by Sanity's AI |
| `metaTitle`, `metaDescription` | The SEO record, when they fit the Studio's rules (title 10 to 40 characters, description 70 to 160) |
| `html` | Not used; it is the same text as `markdown` |
| `keyword`, `date`, `mode` | Not used |

What is still missing (FAQs, categories, a short SEO title) is written by Sanity's AI from the article alone. The answer is checked against the Studio's rules, and numbers the article does not have are refused.

## Answers

| Status | When |
|---|---|
| 200 `{ url, saved }` | `saved` is `draft`, `unchanged` (the post is already there) or `test`. `url` is the post's permanent address; it works once the post is published and the site is redeployed |
| 401 | The signature does not match |
| 422 `{ error }` | The article is not in the expected form, or has something the blog cannot show (a picture in the text, HTML). `error` lists every reason. Nothing is saved |
| 500, 503 | Sanity could not be reached, or a variable is missing |

422 and 5xx also go to PostHog error tracking.

A post is never overwritten. The same article sent again finishes a draft that was left incomplete, and only fills empty fields. An article marked `"test": true` tries the save (as a dry run), the cover, the AI and the web search, and stores nothing. The last three finish after the answer; how they went is in the Vercel log.

## The check before publishing

After the draft is saved, Sanity's AI reads it for sentences a reader should never see. It also picks up to 8 claims that would hurt a reader if out of date; each is searched on the web and compared with what comes back. A figure that no page confirms is flagged too. Problems appear on the post under **Check before publishing** with the sentence, the reason and the source. The words are never changed. The Studio will not publish the post until the list is empty.

A check that fails also appears in that list, and never loses the article.

Cost per article: 3 or 4 of the 1,000 free Sanity AI credits a month (5 or 6 when an answer has to be asked for again), and up to 8 Keenable searches.

`tests/ai-seo-crew-live.spec.ts` runs the AI steps for real on three articles, two with a known mistake. Its first lines say how.
