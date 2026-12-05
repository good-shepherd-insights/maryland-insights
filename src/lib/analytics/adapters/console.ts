import type { Consent } from "../privacy";
import type { BrowserAdapter } from "./types";

/**
 * Local development without a PostHog key: logs what would be sent, sends nothing. Consent is kept for
 * the page view only, so the banner can be tried out.
 */
export function consoleAdapter(log: (...a: unknown[]) => void = console.debug): BrowserAdapter {
  let consent: Consent = "pending";
  const say = (what: string) => (...args: unknown[]) => log(`[analytics] ${what}`, ...args);
  return {
    onReady: (fn) => fn(),
    capture: say("capture"),
    captureException: say("captureException"),
    identify: say("identify"),
    consentStatus: () => consent,
    optIn: () => { consent = "granted"; log("[analytics] opt in"); },
    optOut: () => { consent = "denied"; log("[analytics] opt out"); },
    startReplay: say("start replay"),
    stopReplay: say("stop replay"),
    linkServerRequests: say("link server requests"),
  };
}

/** Production without a key, or preview deployments: does nothing at all. */
export const noopAdapter: BrowserAdapter = {
  onReady: () => {},
  capture: () => {},
  captureException: () => {},
  identify: () => {},
  consentStatus: () => "pending",
  optIn: () => {},
  optOut: () => {},
  startReplay: () => {},
  stopReplay: () => {},
  linkServerRequests: () => {},
};
