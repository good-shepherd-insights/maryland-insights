import { describe, expect, it } from "vitest";
import { renderTable } from "../src/lib/sanity/table";

const rows = (...r: string[][]) => r.map((cells, n) => ({ _type: "tableRow", _key: `r${n}`, cells }));
const wage = {
  _type: "table",
  _key: "wage27",
  caption: "Maryland minimum wage by county, 2027",
  rows: rows(["County", "Hourly rate", "Effective"], ["Montgomery", "$17.65", "July 1, 2027"], ["Howard", "$16.50", "Jan 1, 2027"]),
};

describe("blog body table", () => {
  it("renders a captioned, labelled, scrollable table with a header row", () => {
    const html = renderTable(wage);
    expect(html.startsWith('<div class="bp-table" role="region" tabindex="0" aria-labelledby="table-wage27"><table>')).toBe(true);
    expect(html).toContain('<caption id="table-wage27">Maryland minimum wage by county, 2027</caption>');
    expect(html).toContain('<thead><tr><th scope="col">County</th><th scope="col" class="bp-num">Hourly rate</th><th scope="col">Effective</th></tr></thead>');
    expect(html).toContain('<tr><td>Montgomery</td><td class="bp-num">$17.65</td><td>July 1, 2027</td></tr>');
    expect(html.match(/<tr>/g)).toHaveLength(3);
  });

  it("uses row headers when asked, and no header row when turned off", () => {
    const html = renderTable({ ...wage, headerRow: false, headerColumn: true });
    expect(html).not.toContain("<thead>");
    expect(html).toContain('<tr><th scope="row">County</th>');
    expect(html).toContain('<tr><th scope="row">Montgomery</th><td>$17.65</td>');
  });

  it("leaves an empty top-left corner as a plain cell", () => {
    const html = renderTable({ _key: "c", headerColumn: true, rows: rows(["", "Plan A"], ["Price", "$99"]) });
    expect(html).toContain('<thead><tr><td></td><th scope="col" class="bp-num">Plan A</th></tr></thead>');
  });

  it("names a table without a caption by its headings", () => {
    expect(renderTable({ ...wage, caption: "" })).toContain('aria-label="Table: County, Hourly rate, Effective"');
    expect(renderTable({ _key: "k", headerRow: false, rows: rows(["a", "b"]) })).toContain('aria-label="Table"');
  });

  it("escapes cell text and evens out short rows", () => {
    const html = renderTable({ _key: "x", caption: "<b>", rows: rows(["A", "B"], ['<script>"x"</script>'], []) });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;&quot;x&quot;&lt;/script&gt;");
    expect(html).toContain("<caption");
    expect(html).toContain(">&lt;b&gt;</caption>");
    expect(html).toContain("<tr><td>&lt;script&gt;&quot;x&quot;&lt;/script&gt;</td><td></td></tr>");
    expect(html.match(/<tr>/g)).toHaveLength(2);
  });

  it("renders nothing for a table with no filled cells", () => {
    expect(renderTable({ _key: "e", rows: rows(["", ""]) })).toBe("");
    expect(renderTable(undefined)).toBe("");
  });
});
