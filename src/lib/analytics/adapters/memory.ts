import type { Consent } from "../privacy";
import type { BrowserAdapter } from "./types";

export type MemoryCall = { method: keyof BrowserAdapter; args: unknown[] };

/** In-memory adapter for tests: records every call and keeps its own consent state. */
export function memoryAdapter(initial: Consent = "pending") {
  const calls: MemoryCall[] = [];
  let consent: Consent = initial;
  const rec = (method: keyof BrowserAdapter) => (...args: unknown[]) => void calls.push({ method, args });
  const adapter: BrowserAdapter = {
    onReady: (fn) => fn(),
    capture: rec("capture"),
    captureException: rec("captureException"),
    identify: rec("identify"),
    consentStatus: () => consent,
    optIn: () => { consent = "granted"; calls.push({ method: "optIn", args: [] }); },
    optOut: () => { consent = "denied"; calls.push({ method: "optOut", args: [] }); },
    startReplay: rec("startReplay"),
    stopReplay: rec("stopReplay"),
    linkServerRequests: rec("linkServerRequests"),
  };
  return { adapter, calls, events: () => calls.filter((c) => c.method === "capture").map((c) => c.args[0] as string) };
}
