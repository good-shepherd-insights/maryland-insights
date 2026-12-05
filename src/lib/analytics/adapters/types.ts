import type { Consent } from "../privacy";

/** What the browser facade needs from an analytics vendor. Only adapters implement it. */
export interface BrowserAdapter {
  /** Runs `fn` once the vendor has loaded (immediately if it already has). */
  onReady(fn: () => void): void;
  capture(event: string, properties: Record<string, unknown>): void;
  captureException(error: unknown, properties?: Record<string, unknown>): void;
  identify(distinctId: string, personProperties: Record<string, unknown>): void;
  /** The consent the vendor has stored for this browser. */
  consentStatus(): Consent;
  optIn(): void;
  optOut(): void;
  startReplay(): void;
  stopReplay(): void;
  /** Hostnames whose fetch/XHR requests carry the visitor's analytics IDs to our server; [] stops it. */
  linkServerRequests(hostnames: string[]): void;
}
