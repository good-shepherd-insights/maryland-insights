import { describe, expect, it } from "vitest";
import { MAX_BID_CENTS, MAX_SUBGOALS, MONEY_ERRORS, PERCENT_ERRORS, SUBGOAL_LABEL_MAX, calculate, cleanLabel, goalCents, parseMoney, parsePercent, percentValue, sumPercent } from "../../../src/lib/tools/mbe-goal-calculator/mbe";
import { copy } from "../../../src/lib/tools/content";
import { fixture, renderTool, textOf } from "../harness";

const cents = (s: string) => {
  const r = parseMoney(s);
  if (!r.ok) throw new Error(`${s}: ${r.error}`);
  return r.value;
};
const pct = (s: string) => {
  const r = parsePercent(s);
  if (!r.ok) throw new Error(`${s}: ${r.error}`);
  return r.value;
};

describe("parseMoney", () => {
  it.each([
    ["500000", 50_000_000],
    ["$1,250,000", 125_000_000],
    ["$1,250,000.50", 125_000_050],
    [" 1 250 000 ", 125_000_000],
    ["1 250 000", 125_000_000],
    ["1250000.5", 125_000_050],
    [".99", 99],
    ["12.", 1200],
    ["0", 0],
    ["+42", 4200],
    ["750k", 75_000_000],
    ["1.25m", 125_000_000],
    ["1.25 M", 125_000_000],
    ["2bn", 200_000_000_000],
    ["1.2345678m", 123_456_780],
    ["USD 900", 90_000],
    ["900 usd", 90_000],
    ["US$ 900", 90_000],
    ["0001,000", null],
    ["1,000.10", 100_010],
    ["12.300", 1230],
  ])("%s", (input, expected) => {
    const r = parseMoney(input);
    if (expected === null) expect(r.ok).toBe(false);
    else expect(r).toEqual({ ok: true, value: expected });
  });

  it.each([
    ["", "empty"],
    ["   ", "empty"],
    ["-5", "negative"],
    ["−5", "negative"],
    ["$-5", "negative"],
    ["(1,000)", "negative"],
    ["abc", "invalid"],
    ["1,23", "invalid"],
    ["12,34,567", "invalid"],
    ["1.2.3", "invalid"],
    ["1e6", "invalid"],
    ["k", "invalid"],
    [".", "invalid"],
    ["1.005", "precision"],
    ["1.2345678911m", "precision"],
    ["1000000000000", "tooLarge"],
    ["999999999999999999999", "tooLarge"],
    ["5000b", "tooLarge"],
  ])("rejects %j as %s", (input, error) => expect(parseMoney(input)).toEqual({ ok: false, error }));

  it("accepts the largest bid exactly and nothing above it", () => {
    expect(parseMoney("999,999,999,999.99")).toEqual({ ok: true, value: MAX_BID_CENTS });
    expect(parseMoney("999999999999.995")).toEqual({ ok: false, error: "precision" });
  });
  it("rejects values that are not text or numbers", () => {
    expect(parseMoney(null)).toEqual({ ok: false, error: "invalid" });
    expect(parseMoney({})).toEqual({ ok: false, error: "invalid" });
    expect(parseMoney(1500)).toEqual({ ok: true, value: 150_000 });
  });
});

describe("parsePercent", () => {
  it.each([
    ["29", 290_000, 0],
    ["29%", 290_000, 0],
    [" 7.5 % ", 75_000, 1],
    [".25", 2_500, 2],
    ["0", 0, 0],
    ["100", 1_000_000, 0],
    ["100.0000", 1_000_000, 0],
    ["12.3456", 123_456, 4],
    ["012", 120_000, 0],
  ])("%s", (input, e4, decimals) => expect(parsePercent(input)).toEqual({ ok: true, value: { e4, decimals } }));

  it.each([
    ["", "empty"],
    ["-1", "negative"],
    ["(5)", "negative"],
    ["100.0001", "overHundred"],
    ["100.00001", "overHundred"],
    ["100.123456", "overHundred"],
    ["99.99999", "precision"],
    ["101", "overHundred"],
    ["1000", "overHundred"],
    ["12.34567", "precision"],
    ["29 percent", "invalid"],
    ["2,9", "invalid"],
    ["%", "invalid"],
  ])("rejects %j as %s", (input, error) => expect(parsePercent(input)).toEqual({ ok: false, error }));

  it("lists every error a field can show", () => {
    expect([...MONEY_ERRORS].sort()).toEqual(["empty", "invalid", "negative", "precision", "tooLarge"]);
    expect([...PERCENT_ERRORS].sort()).toEqual(["empty", "invalid", "negative", "overHundred", "precision"]);
  });
});

describe("goalCents", () => {
  it("multiplies exactly", () => {
    expect(goalCents(cents("500,000"), pct("29"))).toBe(14_500_000);
    expect(goalCents(cents("1,000,000"), pct("100"))).toBe(100_000_000);
    expect(goalCents(cents("1,000,000"), pct("0"))).toBe(0);
    expect(goalCents(0, pct("29"))).toBe(0);
  });
  it("rounds up to the next cent, never down", () => {
    // 29% of $100.01 is $29.0029: the goal is met only at $29.01.
    expect(goalCents(cents("100.01"), pct("29"))).toBe(2901);
    // 0.0001% of a cent still needs a cent.
    expect(goalCents(1, pct("0.0001"))).toBe(1);
    // An exact result is not bumped.
    expect(goalCents(cents("100"), pct("29"))).toBe(2900);
  });
  it("stays exact at the largest bid where floats would not", () => {
    expect(goalCents(MAX_BID_CENTS, pct("33.3333"))).toBe(33_333_300_000_000); // 33,333,299,999,999.666667 cents, rounded up
    expect(goalCents(MAX_BID_CENTS, pct("100"))).toBe(MAX_BID_CENTS);
  });
  it("refuses a bid that is not whole, non-negative cents", () => {
    expect(() => goalCents(-1, pct("1"))).toThrow(RangeError);
    expect(() => goalCents(1.5, pct("1"))).toThrow(RangeError);
  });
});

describe("calculate", () => {
  it("gives the MBE dollars once both inputs are valid", () => {
    const r = calculate("$2,400,000", "22.5%");
    expect(r.need).toBe(54_000_000);
    expect(r.subgoals).toEqual([]);
    expect(r.subTotal).toBeNull();
  });
  it("gives no figure while either input is wrong", () => {
    expect(calculate("", "29").need).toBeNull();
    expect(calculate("100", "120").need).toBeNull();
    expect(calculate("100", "120").goal).toEqual({ ok: false, error: "overHundred" });
    expect(calculate("-100", "29").bid).toEqual({ ok: false, error: "negative" });
  });
  it("works out each sub-goal and totals the rows as shown", () => {
    const r = calculate("100.01", "29", [
      { label: "  Group   A ", percent: "7" },
      { label: "Group B", percent: "4.5" },
      { label: "Blank", percent: "" },
      { label: "Bad", percent: "-2" },
    ]);
    expect(r.subgoals.map((s) => [s.label, s.cents])).toEqual([["Group A", 701], ["Group B", 451], ["Blank", null], ["Bad", null]]);
    expect(r.subgoals[3].percent).toEqual({ ok: false, error: "negative" });
    expect(r.subTotal).toEqual({ percent: { e4: 115_000, decimals: 1 }, cents: 1152 });
  });
  it("still checks sub-goal percents when the bid is missing", () => {
    const r = calculate("", "29", [{ label: "", percent: "7" }]);
    expect(r.subgoals[0]).toMatchObject({ percent: { ok: true }, cents: null });
    expect(r.subTotal).toBeNull();
  });
  it("takes at most MAX_SUBGOALS rows", () => {
    const rows = Array.from({ length: MAX_SUBGOALS + 3 }, () => ({ label: "x", percent: "1" }));
    expect(calculate("100", "10", rows).subgoals).toHaveLength(MAX_SUBGOALS);
  });
});

describe("helpers", () => {
  it("cleans a sub-goal name", () => {
    expect(cleanLabel("  a \n b  ")).toBe("a b");
    expect(cleanLabel("x".repeat(200))).toHaveLength(SUBGOAL_LABEL_MAX);
    expect(cleanLabel(5)).toBe("");
  });
  it("sums percents and keeps the most decimals used", () => {
    expect(sumPercent([pct("7"), pct("4.25")])).toEqual({ e4: 112_500, decimals: 2 });
    expect(sumPercent([])).toEqual({ e4: 0, decimals: 0 });
    expect(percentValue(pct("4.25"))).toEqual({ value: 4.25, digits: 2 });
  });
});

describe("page", () => {
  const SLUG = "mbe-goal-calculator";

  it("renders every section from the document's copy", async () => {
    const doc = fixture(SLUG);
    const html = await renderTool(SLUG);
    const text = textOf(html);
    const t = Object.fromEntries(doc.copy.map((c) => [c.key, c.value]));
    expect(html).toMatch(/<h1[^>]*id="mbe-calc-h"[^>]*><mark>MBE Goal Calculator:<\/mark>/);
    for (const k of ["bidLabel", "goalLabel", "goalHint", "calcButton", "resultLabel", "resultEmpty", "wygTitle", "subTitle", "subAdd", "rulesTitle", "step1", "step2Text", "dirTitle", "dirStep1", "dirNotice", "dirLink", "sourcesLabel"]) {
      expect(text, k).toContain(t[k]);
    }
    expect(html).toContain(`href="${t.dirHref}"`);
    for (const s of doc.sources ?? []) expect(html).toContain(s.url);
    // Labelled inputs, a live result, a row template and props for the script.
    expect(html).toMatch(/<label[^>]*for="mbe-bid"/);
    expect(html).toMatch(/<input[^>]*id="mbe-bid"/);
    expect(html).toMatch(/<input[^>]*id="mbe-goal"/);
    expect(html).toMatch(/<output[^>]*data-mbe-need/);
    // One status region announces the result; the figures themselves are not live regions.
    expect(html).toMatch(/<p[^>]*role="status"[^>]*aria-live="polite"[^>]*data-mbe-say/);
    // One live region for the result; the email section has its own status line.
    expect(html.match(/aria-live=/g)).toHaveLength(2);
    expect(html).toMatch(/aria-live="polite"[^>]*data-te-status/);
    // Buttons that need the script start hidden.
    expect(html).toMatch(/<button[^>]*data-mbe-add[^>]*hidden/);
    expect(html).toMatch(/<button[^>]*data-mbe-submit[^>]*hidden/);
    expect(html).toContain("<template data-mbe-row");
    expect(html).toMatch(/data-tool-props="mbe"/);
    // No unfilled tokens, and no figure the page did not get from the visitor outside the tagged example.
    expect(text).not.toMatch(/\{\w+\}/);
    expect(html).toMatch(/data-mbe-example[^]*Example results/);
    const withoutExample = html.replace(/<section[^>]*data-mbe-example[^]*?<\/section>/, "");
    expect(textOf(withoutExample.replace(/<script[^]*?<\/script>/g, "").replace(/<template[^]*?<\/template>/g, ""))).not.toMatch(/\$\d/);
  });

  it("embeds every error message and template the script needs", async () => {
    const html = await renderTool(SLUG);
    const json = /data-tool-props="mbe"[^>]*>([^<]*)<\/script>/.exec(html)?.[1];
    expect(json).toBeTruthy();
    const props = JSON.parse(json!);
    expect(props.max).toBe(MAX_SUBGOALS);
    expect(Object.keys(props.copy.bidError).sort()).toEqual([...MONEY_ERRORS].sort());
    expect(Object.keys(props.copy.goalError).sort()).toEqual([...PERCENT_ERRORS].sort());
    for (const k of ["resultLine", "resultEmpty", "subLegend", "subRemove", "subLimit", "subAmountEmpty", "subTotalLine"]) expect(typeof props.copy[k], k).toBe("string");
  });

  it("fails the build when copy is missing or uses a token the code does not fill", async () => {
    const doc = fixture(SLUG);
    const without = { ...doc, copy: doc.copy.filter((c) => c.key !== "goalError.overHundred" && c.key !== "dirTitle") };
    await expect(renderTool(without)).rejects.toThrow(/missing copy: .*dirTitle.*goalError\.overHundred|missing copy: .*goalError\.overHundred.*dirTitle/);
    const stray = { ...doc, copy: doc.copy.map((c) => (c.key === "resultLine" ? { ...c, value: "{goal} of {total}" } : c)) };
    await expect(renderTool(stray)).rejects.toThrow(/"resultLine" uses \{total\}/);
    const plain = { ...doc, copy: doc.copy.map((c) => (c.key === "dirTitle" ? { ...c, value: "Directory {year}" } : c)) };
    await expect(renderTool(plain)).rejects.toThrow(/"dirTitle" uses \{year\}; it may use no tokens/);
  });

  it("fails the build when the directory link is not an https URL", async () => {
    const doc = fixture(SLUG);
    const bad = (value: string) => ({ ...doc, copy: doc.copy.map((c) => (c.key === "dirHref" ? { ...c, value } : c)) });
    await expect(renderTool(bad("the directory"))).rejects.toThrow(/"dirHref" must be an https URL/);
    await expect(renderTool(bad("http://example.gov/"))).rejects.toThrow(/"dirHref" must be an https URL/);
  });

  it("keeps route copy free of tokens", () => {
    const doc = fixture(SLUG);
    expect(() => copy(doc, ["heroTitle", "heroLead", "heroMark", "faqTitle"], { tokens: { heroTitle: [], heroLead: [], heroMark: [], faqTitle: [] } })).not.toThrow();
    expect(doc.copy.find((c) => c.key === "heroTitle")!.value).toContain(doc.copy.find((c) => c.key === "heroMark")!.value);
  });
});
