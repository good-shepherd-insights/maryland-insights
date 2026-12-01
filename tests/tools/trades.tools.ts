import { describe, expect, it } from "vitest";
import { industries, counties } from "../../src/lib/tools/data";
import { fixture } from "./harness";

const keysOf = (slug: string) => new Set((fixture(slug).copy ?? []).map((c: { key: string }) => c.key));

describe("trades offered by the tools", () => {
  const codes = Object.keys(industries);

  it("covers every trade the Google Profile Audit recognizes, one NAICS code each", () => {
    expect(codes.length).toBe(24);
    for (const code of ["238220", "238160", "238210", "561730", "621210", "722511", "812112", "811111", "5412"]) expect(codes).toContain(code);
  });

  it("gives every trade its words in each tool that offers it", () => {
    const planner = keysOf("service-area-page-planner");
    const housing = keysOf("zip-code-housing-data");
    const audit = keysOf("local-seo-gbp-audit");
    for (const code of codes) {
      expect(planner.has(`trade${code}`) && planner.has(`titleTrade${code}`), `planner ${code}`).toBe(true);
      expect(housing.has(`trade${code}`), `housing ${code}`).toBe(true);
      expect(audit.has(`va.trade${code}`) && audit.has(`va.phrase${code}`), `audit ${code}`).toBe(true);
    }
  });

  it("has published firm counts for the new trades (Frederick County, CBP 2023)", () => {
    const frederick = counties.find((c) => c.fips === "021")!;
    expect(frederick.firms["561730"]).toBe(138);
    expect(frederick.firms["621210"]).toBe(118);
    expect(frederick.firms["722511"]).toBe(192);
  });
});
