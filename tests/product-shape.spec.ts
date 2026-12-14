import { describe, expect, it } from "vitest";
import { buildFields, decodeProductPage, decodeSection, encodeSection } from "../src/lib/products/shape.mjs";
import { FIELDS } from "../src/lib/products/fields.mjs";

// Product sections are stored in Sanity in one shared shape (to stay under the dataset's field limit)
// and decoded back to each component's own props.
const section = {
  _type: "productPlans",
  _key: "s16",
  heading: "Plans",
  lead: null,
  plans: [
    { _type: "plan", _key: "free", name: "Free", price: "0", featured: false, cta: { _type: "link", label: "Start free", link: "https://example.org/sign-up" }, features: ["One project", "$1 of usage"] },
    { _type: "plan", _key: "plan", name: "The Plan", price: "199.99", featured: true, features: [] },
  ],
  image: { src: "/a.png", width: 1328, height: 104 },
};

describe("product section shape", () => {
  const fields: any = buildFields([section]);

  it("round-trips a section exactly", () => {
    expect(decodeSection(JSON.parse(JSON.stringify(encodeSection(section, fields))), fields)).toEqual(section);
  });

  it("stores only shared field names and one items list", () => {
    const stored = encodeSection(section, fields);
    expect(Object.keys(stored).sort()).toEqual(["_key", "_type", "items", "title", "body"].sort());
    expect(stored.items.map((g: any) => g.kind)).toEqual(["plans", "@image"]);
  });

  it("refuses a field the maps do not know", () => {
    expect(() => encodeSection({ ...section, extraField: "x" }, fields)).toThrow(/no shared name/);
  });

  it("keeps existing names when the maps are extended", () => {
    const more: any = buildFields([{ ...section, subheading: "New" }], fields);
    expect(more.productPlans[""]).toMatchObject(fields.productPlans[""]);
  });

  it("decodes only product pages", () => {
    expect(decodeProductPage({ _type: "featurePage", sections: [1] })).toEqual({ _type: "featurePage", sections: [1] });
    expect(decodeProductPage({ _type: "productPage", sections: [{ _type: "productPlans", items: [{ _key: "plans", kind: "plans", items: [] }] }] }).sections[0].plans).toEqual([]);
  });
});

describe("generated field maps", () => {
  it("never give two fields the same shared name at one path", () => {
    for (const [type, paths] of Object.entries(FIELDS))
      for (const [at, map] of Object.entries(paths as Record<string, Record<string, string>>))
        expect(new Set(Object.values(map)).size, `${type} ${at}`).toBe(Object.values(map).length);
  });
});
