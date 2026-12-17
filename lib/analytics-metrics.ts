import { AsyncLocalStorage } from "node:async_hooks";

type Usage = { supabaseRequests: number; storageBytes: number; calculations: number };
const usage = new AsyncLocalStorage<Usage>();

export const measuredFetch: typeof fetch = (...args) => {
  const counters = usage.getStore();
  if (counters) counters.supabaseRequests++;
  return fetch(...args);
};
export function trackStorage(bytes: number) {
  const counters = usage.getStore();
  if (counters) counters.storageBytes += bytes;
}
export function trackCalculation() {
  const counters = usage.getStore();
  if (counters) counters.calculations++;
}

// No query strings, identifiers, response bodies or additional database writes.
export function measure(route: string, run: () => Promise<Response>) {
  const counters = { supabaseRequests: 0, storageBytes: 0, calculations: 0 };
  return usage.run(counters, async () => {
    const start = performance.now();
    let response: Response | undefined;
    try {
      response = await run();
      return response;
    } finally {
      if (process.env.VERCEL_ENV === "production") console.info(JSON.stringify({
        event: "analytics", route, ...counters, status: response?.status ?? 500,
        cache: response?.headers.get("x-analytics-cache") ?? "origin", ms: Math.round(performance.now() - start),
      }));
    }
  });
}
