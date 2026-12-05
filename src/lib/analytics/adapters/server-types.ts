/** What the server facade needs from an analytics vendor. Only adapters implement it. */
export interface ServerAdapter {
  /** Queue an event. Inside `withContext` it carries the visitor's IDs; outside, it is personless. */
  capture(event: string, properties: Record<string, unknown>): void;
  captureException(error: unknown, properties: Record<string, unknown>): void;
  /** Make `distinctId` a person and merge the browser's anonymous ID into it. */
  identify(distinctId: string, email: string, anonDistinctId: string): void;
  withContext<T>(ids: { distinctId: string; sessionId?: string }, fn: () => T): T;
}

/** In-memory server adapter for tests. */
export function memoryServerAdapter() {
  const calls: { method: string; args: unknown[]; context?: { distinctId: string; sessionId?: string } }[] = [];
  let context: { distinctId: string; sessionId?: string } | undefined;
  const adapter: ServerAdapter = {
    capture: (...args) => void calls.push({ method: "capture", args, context }),
    captureException: (...args) => void calls.push({ method: "captureException", args, context }),
    identify: (...args) => void calls.push({ method: "identify", args, context }),
    withContext: (ids, fn) => {
      const outer = context;
      context = ids;
      try {
        const out = fn();
        if (out instanceof Promise) return out.finally(() => { context = outer; }) as never;
        context = outer;
        return out;
      } catch (e) {
        context = outer;
        throw e;
      }
    },
  };
  return { adapter, calls };
}
