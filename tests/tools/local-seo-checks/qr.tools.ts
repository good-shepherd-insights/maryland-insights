import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { QR_MAX_VERSION, encodeQr, penalty, qrPath, versionFor } from "../../../src/lib/tools/local-seo-checks/qr";

// Reference symbols made with the python-qrcode library (level M, byte mode, forced mask), so the
// encoder is checked module for module against an independent implementation.
const reference = JSON.parse(readFileSync(new URL("./fixtures/qr-reference.json", import.meta.url), "utf8")) as {
  cases: Array<{ text: string; mask: number; version: number; rows: string[] }>;
};
const rows = (modules: boolean[][]) => modules.map((r) => r.map((v) => (v ? "1" : "0")).join(""));

describe("QR encoder", () => {
  it.each(reference.cases.map((c) => [c.text.slice(0, 24), c] as const))("matches the reference for %s", (_, c) => {
    const code = encodeQr(c.text, { mask: c.mask });
    expect(code).not.toBeNull();
    expect(code!.version).toBe(c.version);
    expect(code!.size).toBe(c.version * 4 + 17);
    expect(rows(code!.modules)).toEqual(c.rows);
  });

  it("covers version information blocks (version 7 and up)", () => {
    expect(reference.cases.some((c) => c.version >= 7)).toBe(true);
  });

  it("picks the mask with the lowest penalty", () => {
    const text = reference.cases[1].text;
    const chosen = encodeQr(text)!;
    const scores = Array.from({ length: 8 }, (_, m) => penalty(encodeQr(text, { mask: m })!.modules));
    expect(penalty(chosen.modules)).toBe(Math.min(...scores));
    expect(scores.indexOf(Math.min(...scores))).toBe(chosen.mask);
  });

  it("picks the smallest version that fits, and refuses what does not", () => {
    expect(versionFor(0)).toBe(1);
    expect(versionFor(14)).toBe(1);
    expect(versionFor(15)).toBe(2);
    expect(versionFor(666)).toBe(QR_MAX_VERSION);
    expect(versionFor(667)).toBeNull();
    expect(encodeQr("x".repeat(667))).toBeNull();
    expect(() => encodeQr("x", { mask: 8 })).toThrow();
  });

  it("encodes text as UTF-8", () => {
    expect(encodeQr("é".repeat(7))!.version).toBe(1);
    expect(encodeQr("é".repeat(8))!.version).toBe(2);
  });

  it("draws one path segment per run of dark modules, inside the quiet zone", () => {
    const code = encodeQr("https://example.com/")!;
    const d = qrPath(code, 4);
    const runs = code.modules.reduce((n, r) => n + r.filter((v, x) => v && !r[x - 1]).length, 0);
    expect(d.match(/M/g)).toHaveLength(runs);
    expect(d.startsWith("M4 4h7v1h-7z")).toBe(true);
  });
});
