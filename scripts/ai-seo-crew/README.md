# AI SEO Crew to the blog

Saves an article written by [AI SEO Crew](https://www.aiseocrew.com) in Sanity as a blog post **draft** with its SEO record. It never publishes a post.

Articles are read through AI SEO Crew's connector (`list_articles`, `get_article`), not its webhook: the webhook's format is not published, and the connector already returns the finished text.

## One folder per article

| File | Holds |
|---|---|
| `article.md` | What `get_article` returned, with any correction the owner has approved |
| `extra.json` | What the blog requires and the article does not include: `slug`, `seoTitle` (40 characters at most), `categories` (by title), `imageAlt`, `faqs` |
| `cover.webp`, `.png` or `.jpg` | The cover, 1740x1320 |

FAQ answers may only say what the article says.

## Run

```bash
node scripts/ai-seo-crew/import.mjs <folder>        # checks; saves nothing
SANITY_AUTH_TOKEN=... node scripts/ai-seo-crew/import.mjs <folder> --yes
```

The importer never changes the article's words. The only edits are that links to this site become paths, and the source list the connector adds at the end is left out, after checking that the article links to every source.

It stops, and lists every problem, when something is missing, breaks a Studio rule, or is a kind of content the blog cannot show (tables, images, HTML, nested lists). It never overwrites a post or record that already exists.

The SEO record is saved published because the Studio will not publish a post until its record is. The site ignores a record whose post is not published.
