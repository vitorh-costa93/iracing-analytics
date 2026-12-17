import { afterEach, expect, it, vi } from "vitest";
import { fetchPanel, invalidatePanels, peekPanel } from "./panel-cache";
import { runDataSync } from "./data-sync-action";

const url = "/api/telemetry/car-comparison?category=gt3";
const ok = () => Response.json({ status: "ok" });
afterEach(() => { invalidatePanels(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it("shares concurrent requests with independent bodies and keeps filters separate", async () => {
  const fetcher = vi.fn(async () => ok());
  vi.stubGlobal("fetch", fetcher);
  const both = await Promise.all([fetchPanel(url), fetchPanel(url)]);
  for (const response of both) expect(await response.json()).toEqual({ status: "ok" });
  await fetchPanel(url);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await fetchPanel(url + "&season=1");
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("expires comparisons after five minutes and honours earlier server boundaries", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(ok()).mockResolvedValueOnce(
    Response.json({ status: "ok", cacheValidUntil: new Date(Date.now() + 1000).toISOString() })));
  await fetchPanel(url);
  await fetchPanel("/api/dashboard/overview");
  vi.advanceTimersByTime(1000);
  expect(peekPanel("/api/dashboard/overview")).toBeNull();
  expect(peekPanel(url)).toBeTruthy();
  vi.advanceTimersByTime(299_000);
  expect(peekPanel(url)).toBeNull();
});

it("retries failures and skips partial, stale, expired and no-store responses", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(Response.json({ status: "partial" }))
    .mockResolvedValueOnce(Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } }))
    .mockResolvedValueOnce(Response.json({ status: "ok" }, { headers: { "X-Analytics-Cache": "STALE" } }))
    .mockResolvedValueOnce(Response.json({ status: "ok" }, { headers: { "X-Analytics-Generated-At": new Date(0).toISOString() } })));
  await expect(fetchPanel(url)).rejects.toThrow("offline");
  for (let i = 0; i < 4; i++) {
    await fetchPanel(url);
    expect(peekPanel(url)).toBeNull();
  }
});

it("does not let obsolete responses overwrite the new generation", async () => {
  let finish!: (r: Response) => void;
  vi.stubGlobal("fetch", vi.fn().mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(ok()));
  const old = fetchPanel(url);
  invalidatePanels();
  await fetchPanel(url);
  finish(Response.json({ status: "ok", old: true }));
  await old;
  expect(peekPanel(url)).toEqual({ status: "ok" });
});

it("always revalidates private setup reads", async () => {
  const fetcher = vi.fn(async () => ok());
  vi.stubGlobal("fetch", fetcher);
  await fetchPanel("/api/setup/inventory");
  await fetchPanel("/api/setup/inventory");
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("one manual status request clears all panel snapshots", async () => {
  vi.stubGlobal("window", new EventTarget());
  const fetcher = vi.fn(async () => ok());
  vi.stubGlobal("fetch", fetcher);
  await fetchPanel(url);
  await Promise.all([runDataSync(), runDataSync()]);
  expect(peekPanel(url)).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("expires the season list at a numeric calendar boundary", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ status: "ok", cacheValidUntil: Date.now() + 1000 })));
  await fetchPanel(url);
  expect(peekPanel(url)).toBeTruthy();
  vi.advanceTimersByTime(1000);
  expect(peekPanel(url)).toBeNull();
});

it("expires only dependent snapshots and aliases the default race", async () => {
  const race = "/api/telemetry/race-debrief";
  const dashboard = "/api/dashboard/overview";
  const fetcher = vi.fn(async () => Response.json({ status: "ok", selectedId: "42" }));
  vi.stubGlobal("fetch", fetcher);
  for (const path of [race, race + "?raceId=42", dashboard, url]) await fetchPanel(path);
  expect(fetcher).toHaveBeenCalledTimes(3);
  invalidatePanels(false, ["reference"]);
  expect(peekPanel(race)).toBeNull();
  expect(peekPanel(race + "?raceId=42")).toBeNull();
  expect(peekPanel(url)).toBeTruthy();
  invalidatePanels(false, ["laps"]);
  expect(peekPanel(url)).toBeNull();
  expect(peekPanel(dashboard)).toBeTruthy();
  invalidatePanels(false, ["results"]);
  expect(peekPanel(dashboard)).toBeNull();
});

it("subtracts CDN age without a generation header", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ status: "ok" },
    { headers: { Age: "59", "Cache-Control": "public, s-maxage=60" } })));
  await fetchPanel(url);
  expect(peekPanel(url)).toBeTruthy();
  vi.advanceTimersByTime(1000);
  expect(peekPanel(url)).toBeNull();
});

it("ignores sync heartbeats but notices corrections with unchanged import dates", async () => {
  const { refreshSyncStatus } = await import("./use-sync-status");
  const status = (heartbeat: number, laps: number) => Response.json({
    status: "ok", changes: { laps }, sources: { telemetry: { lastSuccessAt: heartbeat, lastLapAt: null } },
  });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(status(1, 1)).mockResolvedValueOnce(ok())
    .mockResolvedValueOnce(status(2, 1)).mockResolvedValueOnce(status(3, 2)));
  await refreshSyncStatus();
  await fetchPanel(url);
  await refreshSyncStatus();
  expect(peekPanel(url)).toBeTruthy();
  await refreshSyncStatus();
  expect(peekPanel(url)).toBeNull();
});
