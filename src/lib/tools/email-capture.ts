/**
 * Browser side of the "Email me …" section every free tool shows next to its result
 * (src/layouts/components/tools/shared/ToolEmail.astro). On submit it saves the visitor's email once
 * with /api/lead (an Audit Report in the CRM named for the tool, src/lib/crm/auditService.ts), then
 * opens the visitor's own email app with a plain-text summary of their result addressed to them, the
 * same delivery the Google Post Generator uses. The section's words come from data attributes, so
 * every word stays in the tool's page copy.
 */
import { isEmail, saveLead, type LeadResult } from "./lead";

/** Longest body a mailto link carries safely across email apps; longer summaries end with the link. */
export const MAILTO_BODY_MAX = 1800;

/** A mailto link to `to` with the subject and body. A body over the limit is cut at a line and ends with `more`. */
export function mailtoSummary(to: string, subject: string, body: string, more = ""): string {
  let text = body.trim();
  if (text.length > MAILTO_BODY_MAX) {
    const tail = more ? `\n\n${more}` : "";
    const room = MAILTO_BODY_MAX - tail.length;
    const cut = text.lastIndexOf("\n", room);
    text = `${text.slice(0, cut > 0 ? cut : room).trimEnd()}${tail}`;
  }
  const address = isEmail(to) ? to.trim() : "";
  return `mailto:${encodeURIComponent(address).replace(/%40/g, "@")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
}

export type ToolEmailOptions = {
  /** The tool's address, e.g. "google-profile-audit": the lead's service id. */
  tool: string;
  /** What the result on screen is for (a business, county or address), named in the subject; "" for none. */
  name?: () => string;
  /** The plain-text summary of the result on screen now. */
  body: () => string;
  /** The business the result is for, when the tool knows one. */
  business?: () => string;
  /** Where the visitor's email app is sent (tests pass a recorder). */
  open?: (href: string) => void;
  /** The lead request (tests pass a mock). */
  post?: typeof fetch;
};

/**
 * The plain-text summary of what is on screen: the visible text of each result element, one block per
 * element, lines trimmed and blank runs collapsed. Hidden elements (and hidden parts of them) are left out.
 */
export function summaryOf(elements: (HTMLElement | null | undefined)[], link: string): string {
  const blocks = elements
    .filter((el): el is HTMLElement => !!el && !el.closest("[hidden]") && el.offsetParent !== null)
    .map((el) => el.innerText.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n"))
    .filter(Boolean);
  return [...blocks, link].join("\n\n");
}

/** The tool's email section, or null when the page has none. */
export const toolEmailSection = (tool: string) => document.querySelector<HTMLElement>(`[data-te="${tool}"]`);

/** Show or hide the tool's email section (results-dependent tools show it once there is a result). */
export function showToolEmail(tool: string, show: boolean): void {
  const sec = toolEmailSection(tool);
  if (sec) sec.hidden = !show;
}

/** Wire the tool's email form. Returns the pending save of the last submit, for tests. */
export function wireToolEmail(o: ToolEmailOptions): { last: () => Promise<LeadResult> | null } {
  const sec = toolEmailSection(o.tool);
  let last: Promise<LeadResult> | null = null;
  if (!sec) return { last: () => last };
  const form = sec.querySelector<HTMLFormElement>("[data-te-form]")!;
  const input = sec.querySelector<HTMLInputElement>("[data-te-email]")!;
  const err = sec.querySelector<HTMLElement>("[data-te-err]")!;
  const status = sec.querySelector<HTMLElement>("[data-te-status]")!;
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const open = o.open ?? ((href: string) => { window.location.href = href; });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (submit.getAttribute("aria-disabled") === "true") return;
    if (!isEmail(input.value)) {
      err.textContent = sec.dataset.error ?? "";
      input.setAttribute("aria-invalid", "true");
      input.focus();
      return;
    }
    err.textContent = "";
    input.removeAttribute("aria-invalid");
    submit.setAttribute("aria-disabled", "true");
    const email = input.value.trim();
    last = saveLead(o.tool, email, o.business?.() ?? "", o.post);
    void last.then((r) => {
      status.textContent = (r === "saved" ? sec.dataset.saved : sec.dataset.failed) ?? "";
      status.hidden = false;
      submit.removeAttribute("aria-disabled");
    });
    const more = (sec.dataset.more ?? "").replace("{link}", window.location.origin + window.location.pathname);
    const name = (o.name?.() ?? "").trim();
    const subject = name ? (sec.dataset.subject ?? "").replace("{name}", name) : (sec.dataset.subjectBlank ?? "");
    open(mailtoSummary(email, subject, o.body(), more));
  });
  return { last: () => last };
}
