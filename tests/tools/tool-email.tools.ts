import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { auditServiceFromSlug } from "../../src/lib/crm/auditService";
import { MAILTO_BODY_MAX, mailtoSummary, wireToolEmail } from "../../src/lib/tools/email-capture";
import { renderTool, textOf } from "./harness";

/** Every tool that gained "Email me …", its page id, its component folder and its button words. */
const TOOLS = [
  { slug: "google-profile-audit", dir: "local-seo-checks", button: "Email me this audit" },
  { slug: "local-seo-audit", dir: "visibility-audit", button: "Email me this audit" },
  { slug: "service-area-page-planner", dir: "town-page-planner", button: "Email me my town page plan" },
  { slug: "zip-code-housing-data", dir: "zip-demand-report", button: "Email me this housing report" },
  { slug: "beps-covered-buildings", dir: "beps-buildings", button: "Email me my building's BEPS deadlines" },
  { slug: "mbe-goal-calculator", dir: "mbe-goal-calculator", button: "Email me this MBE breakdown" },
  { slug: "annual-report-deadlines", dir: "annual-report-deadlines", button: "Email me my filing dates" },
] as const;

describe("every tool has an Email me section", () => {
  for (const tool of TOOLS) {
    it(`${tool.slug}: renders the form with honest words and a privacy link, and wires it to its own id`, async () => {
      const html = await renderTool(tool.slug);
      const text = textOf(html);
      expect(html).toContain(`data-te="${tool.slug}"`);
      expect(html).toMatch(/<form[^>]*data-te-form/);
      expect(html).toMatch(/<input[^>]*type="email"[^>]*data-te-email/);
      expect(text).toContain(tool.button);
      expect(text).toContain("We save your email so Maryland Insights can follow up");
      expect(html).toMatch(/<a href="\/privacy-policy"[^>]*>Privacy policy<\/a>/);
      expect(auditServiceFromSlug(tool.slug)).toBeTruthy();
      const src = readFileSync(`src/layouts/components/tools/${tool.dir}/Tool.astro`, "utf8");
      expect(src).toContain(`tool: "${tool.slug}"`);
      expect(src).toContain(`<ToolEmail tool="${tool.slug}"`);
    });
  }
});

/* A small stand-in for the page: just what wireToolEmail touches. */
type Handler = (e: { preventDefault: () => void }) => void;
function fakePage(tool: string) {
  const attrs = (init: Record<string, string> = {}) => {
    const a: Record<string, string> = { ...init };
    return { setAttribute: (k: string, v: string) => (a[k] = v), getAttribute: (k: string) => a[k] ?? null, removeAttribute: (k: string) => delete a[k] };
  };
  const input = { value: "", focus: vi.fn(), ...attrs() };
  const err = { textContent: "" };
  const status = { textContent: "", hidden: true };
  const submit = { ...attrs() };
  let onSubmit: Handler | null = null;
  const form = { addEventListener: (_: string, h: Handler) => (onSubmit = h), querySelector: () => submit };
  const sec = {
    hidden: false,
    dataset: { subject: "Report for {name}", subjectBlank: "Your report", saved: "Saved.", failed: "Not saved.", error: "Bad email.", more: "More: {link}" },
    querySelector: (sel: string) => ({ "[data-te-form]": form, "[data-te-email]": input, "[data-te-err]": err, "[data-te-status]": status } as Record<string, unknown>)[sel],
  };
  vi.stubGlobal("document", { querySelector: (sel: string) => (sel === `[data-te="${tool}"]` ? sec : null) });
  vi.stubGlobal("window", { location: { origin: "https://marylandinsights.com", pathname: `/tools/${tool}` } });
  return { input, err, status, submit: () => onSubmit!({ preventDefault: () => {} }) };
}

afterEach(() => vi.unstubAllGlobals());

describe("submitting saves exactly { email, service } once and opens the visitor's email app", () => {
  for (const tool of TOOLS) {
    it(tool.slug, async () => {
      const page = fakePage(tool.slug);
      const post = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
      const opened: string[] = [];
      const wired = wireToolEmail({ tool: tool.slug, name: () => "Frederick County", body: () => "Line one\nLine two", post, open: (h) => opened.push(h) });

      page.input.value = "not an email";
      page.submit();
      expect(post).not.toHaveBeenCalled();
      expect(page.err.textContent).toBe("Bad email.");

      page.input.value = ` Owner+${tool.slug}@Example.com `;
      page.submit();
      page.submit(); // a double press while saving makes no second request
      await wired.last();
      expect(post).toHaveBeenCalledOnce();
      const [url, init] = post.mock.calls[0] as [string, RequestInit];
      expect(url).toBe("/api/lead");
      expect(JSON.parse(init.body as string)).toEqual({ email: `owner+${tool.slug}@example.com`, service: tool.slug });
      expect(page.status.textContent).toBe("Saved.");
      expect(opened).toHaveLength(1);
      expect(opened[0]).toMatch(/^mailto:Owner%2B/);
      expect(decodeURIComponent(opened[0])).toContain("subject=Report for Frederick County");
      expect(decodeURIComponent(opened[0])).toContain("Line one\nLine two");
    });
  }
});

describe("mailtoSummary", () => {
  it("keeps short bodies whole and cuts long ones at a line, ending with the link", () => {
    expect(decodeURIComponent(mailtoSummary("a@b.co", "S", "x\ny"))).toBe("mailto:a@b.co?subject=S&body=x\ny");
    const long = Array.from({ length: 400 }, (_, i) => `Row ${i} with some figures`).join("\n");
    const body = decodeURIComponent(mailtoSummary("a@b.co", "S", long, "More: https://x").split("&body=")[1]);
    expect(body.length).toBeLessThanOrEqual(MAILTO_BODY_MAX);
    expect(body.endsWith("More: https://x")).toBe(true);
    expect(body).toMatch(/Row \d+ with some figures\n\nMore/);
  });
});
