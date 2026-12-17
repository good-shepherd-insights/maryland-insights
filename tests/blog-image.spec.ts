import { describe, expect, it } from "vitest";
import { renderBodyImage } from "../src/lib/sanity/bodyImage";
import { renderPortableText } from "../src/lib/sanity/portableText";

const base = "https://cdn.sanity.io/images/089yj83f/production/abc123-2400x1350.png";
const chart = { _type: "image", _key: "k1", asset: { _ref: "image-abc123-2400x1350-png" }, alt: "Calls by month, 2026", caption: "Source: Google Business Profile" };

describe("blog body image", () => {
  it("renders a lazy, sized, responsive figure with its caption", () => {
    const html = renderBodyImage(chart);
    expect(html.startsWith('<figure class="bp-figure"><img src="')).toBe(true);
    expect(html).toContain(`src="${base}?w=820&amp;auto=format&amp;q=80&amp;fit=max"`);
    expect(html).toContain('width="820" height="461"');
    expect(html).toContain('alt="Calls by month, 2026" loading="lazy" decoding="async"');
    expect(html).toContain(`${base}?w=1640&amp;auto=format&amp;q=80&amp;fit=max 1640w"`);
    expect(html).toContain('sizes="(min-width: 900px) 820px, calc(100vw - 40px)"');
    expect(html).toContain("<figcaption>Source: Google Business Profile</figcaption></figure>");
  });

  it("never asks for a size wider than the file", () => {
    const html = renderBodyImage({ ...chart, asset: { _ref: "image-small1-500x300-jpg" }, caption: "" });
    expect(html).toContain('width="500" height="300"');
    expect(html).toContain("?w=500&amp;");
    expect(html).not.toContain("w=640");
    expect(html).not.toContain("<figcaption>");
  });

  it("skips an image with no alt text or no Sanity file, and escapes text", () => {
    expect(renderBodyImage({ ...chart, alt: " " })).toBe("");
    expect(renderBodyImage({ alt: "x", asset: { _ref: "file-nope" } })).toBe("");
    expect(renderBodyImage(undefined)).toBe("");
    const html = renderBodyImage({ ...chart, alt: 'A "quoted" <b>', caption: "<script>" });
    expect(html).toContain('alt="A &quot;quoted&quot; &lt;b&gt;"');
    expect(html).toContain("<figcaption>&lt;script&gt;</figcaption>");
  });
});

describe("post body with tables and images", () => {
  const text = (key: string, t: string, style = "normal") => ({ _type: "block", _key: key, style, markDefs: [], children: [{ _type: "span", _key: `${key}s`, text: t, marks: [] }] });

  it("renders text-only bodies exactly as before", () => {
    const html = renderPortableText([text("a", "Intro"), text("b", "Rates by county", "h2"), text("c", "Body")]);
    expect(html).toBe('<p>Intro</p><h2 id="rates-by-county">Rates by county</h2><p>Body</p>');
  });

  it("places tables and images where they sit in the body", () => {
    const table = { _type: "table", _key: "t", caption: "Rates", rows: [{ cells: ["County", "Rate"] }, { cells: ["Howard", "$16.50"] }] };
    const html = renderPortableText([text("a", "Before"), table, chart, text("b", "After")]);
    expect(html.indexOf("<p>Before</p>")).toBe(0);
    expect(html.indexOf('<div class="bp-table"')).toBeGreaterThan(0);
    expect(html.indexOf('<figure class="bp-figure">')).toBeGreaterThan(html.indexOf("</table></div>"));
    expect(html.endsWith("<p>After</p>")).toBe(true);
  });
});
