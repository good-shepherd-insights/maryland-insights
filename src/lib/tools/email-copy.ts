/**
 * The words of a tool's "Email me …" section (shared/ToolEmail.astro), read from the tool's page copy.
 * `emailSubject` may name what the result is for ({name}); `emailMore` ends a long summary with the
 * tool's address ({link}).
 */
import { copy, type ToolPage } from "./content";
import type { ToolEmailCopy } from "@/components/tools/shared/ToolEmail.astro";

export const EMAIL_KEYS = [
  "emailTitle", "emailMark", "emailLead", "emailLabel", "emailPlaceholder", "emailButton", "emailNote", "emailPrivacy",
  "leadSaved", "leadFailed", "emailError", "emailMore", "emailSubject", "emailSubjectBlank",
] as const;

export type ToolEmailWords = { section: ToolEmailCopy; subject: string; subjectBlank: string };

export function toolEmailWords(doc: ToolPage): ToolEmailWords {
  const t = copy(doc, EMAIL_KEYS, {
    tokens: {
      emailTitle: [], emailMark: [], emailLead: [], emailLabel: [], emailPlaceholder: [], emailButton: [], emailNote: [], emailPrivacy: [],
      leadSaved: [], leadFailed: [], emailError: [], emailMore: ["link"], emailSubject: ["name"], emailSubjectBlank: [],
    },
  });
  return {
    section: {
      title: t.emailTitle, mark: t.emailMark, lead: t.emailLead, label: t.emailLabel, placeholder: t.emailPlaceholder,
      button: t.emailButton, note: t.emailNote, privacy: t.emailPrivacy, saved: t.leadSaved, failed: t.leadFailed,
      error: t.emailError, more: t.emailMore,
    },
    subject: t.emailSubject,
    subjectBlank: t.emailSubjectBlank,
  };
}
