import { expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";

const state = vi.hoisted(() => ({ bounds: [] as string[], queries: 0 }));
vi.mock("@/lib/cache", () => {
  const cache = new Map();
  return {
    CACHE_TAGS: { results: "results", laps: "laps" },
    cachedJson: (value: unknown) => Response.json(value),
    cachedQuery: async (parts: unknown[], read: () => Promise<unknown>) => {
      const key = parts.join("|");
      if (!cache.has(key)) cache.set(key, await read());
      return cache.get(key);
    },
  };
});
vi.mock("@/lib/supabase-admin", () => ({
  supabaseAdmin: { rpc: async (name: string, args: { p_start: string; p_end: string }) => {
    if (name === "analytics_history_meta") return { data: {
      driver: { id: "driver" }, summary: [{ season_id: 36, season_name: "Test" }],
      calendar: [{ season_id: 36, season_start: "2026-12-14" }], histPerf: [],
    } };
    if (name !== "analytics_history_races") throw new Error("Unexpected grid query");
    if (args.p_start) state.bounds.push(">=" + args.p_start);
    if (args.p_end) state.bounds.push("<" + args.p_end);
    state.queries++;
    return { data: [] };
  } },
}));

it("shares empty season rows across segments and applies the exclusive 84-day end in SQL", async () => {
  const get = async (season: string, segment: string) => {
    const response = await GET(new NextRequest("https://example.org/api/telemetry/history?seasonId=" + season + "&segment=" + segment));
    expect(await response.json()).toMatchObject({ status: "ok", historical: [] });
  };
  for (const segment of ["gt3", "sf", "imsa"]) await get("36", segment);
  expect(state.queries).toBe(1);
  await get("all", "gt3");
  await get("unknown", "gt3");
  expect(state.queries).toBe(2);
  expect(state.bounds).toEqual([">=2026-12-14T00:00:00.000Z", "<2027-03-08T00:00:00.000Z"]);
});
