import { gzipSync, gunzipSync } from "node:zlib";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  usedToday: 0,
  shared: new Map<string, string>(),
  failCache: false,
  objects: new Map<string, Buffer>(),
  downloads: [] as string[],
  recorded: [] as Array<{ p_bytes: number; p_blocked: boolean }>,
  uploads: [] as Array<{ path: string; body: Buffer; contentType?: string }>,
  lapUpdates: [] as Array<{ values: unknown; id: string }>,
}));

vi.mock("./cache", () => ({
  CACHE_TAGS: { results: "results" },
  cachedQuery: async (parts: string[], fn: () => Promise<string>) => {
    if (parts[0] === "comparison-calendar") return [
      { season_id: 35, season_name: "Current", season_start: new Date(Date.now() - 85 * 86400000).toISOString() },
      { season_id: 34, season_name: "Previous", season_start: new Date(Date.now() - 176 * 86400000).toISOString() },
    ];
    const key = parts.join("|");
    if (state.shared.has(key)) return state.shared.get(key);
    const value = await fn();
    if (state.failCache) throw new Error("Cache unavailable");
    state.shared.set(key, value);
    return value;
  },
}));

vi.mock("@/lib/supabase-admin", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      return { update: (values: unknown) => ({ eq: async (_col: string, id: string) => { state.lapUpdates.push({ values, id }); return { error: null }; } }) };
    },
    rpc: async (name: string, { p_path }: { p_path: string }) => {
      if (name !== "reserve_telemetry_download" || p_path === "rpc-error") return { error: true };
      const bytes = state.objects.get(p_path)?.length;
      if (!bytes) return { data: { status: "unavailable" } };
      const blocked = state.usedToday + bytes > 100 * 1024 * 1024;
      state.recorded.push({ p_bytes: blocked ? 0 : bytes, p_blocked: blocked });
      if (!blocked) state.usedToday += bytes;
      return { data: { status: blocked ? "blocked" : "reserved", bytes, etag: "test" } };
    },
    storage: {
      from: () => ({
        upload: async (path: string, body: Buffer, opts: { contentType?: string }) => { state.uploads.push({ path, body, contentType: opts?.contentType }); return { error: null }; },
      }),
    },
  },
}));

vi.mock("./reserved-object", () => ({
  readReservedObject: async (_bucket: string, path: string) => {
    state.downloads.push(path);
    return state.objects.get(path);
  },
}));

const mod = await import("./telemetry-storage");

beforeEach(() => {
  state.shared.clear(); state.failCache = false;
  state.usedToday = 0; state.objects.clear(); state.downloads = []; state.recorded = []; state.uploads = []; state.lapUpdates = [];
});

describe("telemetry-storage", () => {
  it("reloads an updated reference while caching the same uploaded version", async () => {
    const path='references/versioned.csv';state.objects.set(path,Buffer.from('old'));
    expect(await mod.readTelemetryText(path,'telemetry-references','v1')).toBe('old');
    state.objects.set(path,Buffer.from('new'));
    expect(await mod.readTelemetryText(path,'telemetry-references','v2')).toBe('new');
    expect(await mod.readTelemetryText(path,'telemetry-references','v2')).toBe('new');
    expect(state.downloads).toEqual([path,path]);
  });
  it("gunzips .csv.gz laps (routes used to parse the raw gzip bytes as text)", async () => {
    state.objects.set("laps/1/a.csv.gz", gzipSync(Buffer.from("t,x\n1,2\n")));
    expect(await mod.readTelemetryText("laps/1/a.csv.gz")).toBe("t,x\n1,2\n");
  });

  it("reads plain .csv laps unchanged and records the downloaded bytes", async () => {
    state.objects.set("laps/1/b.csv", Buffer.from("t,x\n3,4\n"));
    expect(await mod.readTelemetryText("laps/1/b.csv")).toBe("t,x\n3,4\n");
    expect(state.recorded).toEqual([{ p_bytes: 8, p_blocked: false }]);
  });

  it("refuses to download once the daily budget is reached", async () => {
    state.usedToday = mod.TELEMETRY_DAILY_DOWNLOAD_BUDGET_BYTES;
    state.objects.set("laps/1/c.csv", Buffer.from("x"));
    const blocked = vi.fn();
    expect(await mod.readTelemetryText("laps/1/c.csv", "telemetry", undefined, blocked)).toBeNull();
    expect(blocked).toHaveBeenCalledOnce();
    expect(state.downloads).toEqual([]);
    expect(state.recorded).toEqual([{ p_bytes: 0, p_blocked: true }]);
  });

  it("serves a repeated read from the in-memory cache without downloading again", async () => {
    state.objects.set("laps/1/d.csv", Buffer.from("t\n1\n"));
    await mod.readTelemetryText("laps/1/d.csv");
    await mod.readTelemetryText("laps/1/d.csv");
    expect(state.downloads).toEqual(["laps/1/d.csv"]);
  });

  it("stores live-fetched CSVs gzipped as .csv.gz, never as plain .csv", async () => {
    const path = await mod.storeTelemetryCsv(7, "lap-9", "t,x\n5,6\n");
    expect(path).toBe("laps/7/lap-9.csv.gz");
    expect(state.uploads[0].contentType).toBe("application/gzip");
    expect(gunzipSync(state.uploads[0].body).toString()).toBe("t,x\n5,6\n");
    expect(state.lapUpdates).toEqual([{ values: { telemetry_path: "laps/7/lap-9.csv.gz" }, id: "lap-9" }]);
  });
});

describe("shared telemetry", () => {
  const read = (path: string, seasonId = 35, blocked?: () => void) =>
    mod.readTelemetryText(path, "telemetry", undefined, blocked, { seasonId });

  it("reuses current test-week data across instances, without spending the download budget twice", async () => {
    const path = "laps/1/current.csv.gz";
    state.objects.set(path, gzipSync("t,x\n1,2\n"));
    expect(await Promise.all([read(path), read(path)])).toEqual(["t,x\n1,2\n", "t,x\n1,2\n"]);
    expect(state.shared.size).toBe(1);
    expect([...state.shared.keys()][0]).not.toContain(path);
    vi.resetModules();
    const other = await import("./telemetry-storage");
    state.usedToday = mod.TELEMETRY_DAILY_DOWNLOAD_BUDGET_BYTES;
    expect(await other.readTelemetryText(path, "telemetry", undefined, undefined, { startTime: new Date().toISOString() })).toBe("t,x\n1,2\n");
    expect(state.downloads).toEqual([path]);
    expect(state.recorded).toHaveLength(1);
  });

  it("keeps current samples in memory when history fills the cache", async () => {
    const path = "laps/2/priority.csv";
    state.objects.set(path, Buffer.from("t\n1"));
    await read(path);
    for (let i = 0; i < 65; i++) {
      const old = "laps/2/old" + i;
      state.objects.set(old, Buffer.from("t\n0"));
      await read(old, 34);
    }
    expect(state.shared.size).toBe(1);
    state.shared.clear();
    expect(await read(path)).toBe("t\n1");
    expect(state.downloads.filter(item => item === path)).toHaveLength(1);
  });

  it("reports a blocked read to every waiter and retries after recovery", async () => {
    const path = "laps/1/blocked.csv";
    state.objects.set(path, Buffer.from("x"));
    state.usedToday = mod.TELEMETRY_DAILY_DOWNLOAD_BUDGET_BYTES;
    const a = vi.fn(), b = vi.fn();
    expect(await Promise.all([read(path, 35, a), read(path, 35, b)])).toEqual([null, null]);
    expect(a).toHaveBeenCalledOnce();
    expect(b).toHaveBeenCalledOnce();
    expect(state.recorded).toEqual([{ p_bytes: 0, p_blocked: true }]);
    expect(state.shared.size).toBe(0);
    state.usedToday = 0;
    state.objects.set(path, Buffer.from("t\n2"));
    expect(await read(path)).toBe("t\n2");
  });

  it("falls back without a second download if the server cache fails to write", async () => {
    const path = "laps/1/fallback.csv";
    state.objects.set(path, Buffer.from("t\n3"));
    state.failCache = true;
    expect(await read(path)).toBe("t\n3");
    expect(state.downloads).toEqual([path]);
  });

  it("does not share a corrupt gzip or a missing object", async () => {
    const path = "laps/1/corrupted.csv.gz";
    state.objects.set(path, Buffer.from([31, 139, 0]));
    expect(await read(path)).toBeNull();
    expect(await read("laps/1/missing.csv")).toBeNull();
    state.objects.set(path, gzipSync("  "));
    expect(await read(path)).toBeNull();
    expect(state.shared.size).toBe(0);
  });
});

it("changes trace priority at the official season boundary, including date-only race metadata", async () => {
  const { currentTraceSeason } = await import("./telemetry-calendar");
  const rows = [
    { season_id: 35, season_name: "2026 Season 4", season_start: "2026-09-15T00:00:00Z" },
    { season_id: 36, season_name: "2027 Season 1", season_start: "2026-12-15T00:00:00Z" },
  ];
  const reset = Date.parse(rows[1].season_start);
  expect(currentTraceSeason(rows, { startTime: rows[0].season_start }, reset - 1)?.seasonEnd).toBe(reset);
  expect(currentTraceSeason(rows, { seasonId: 35 }, reset)).toBeNull();
  expect(currentTraceSeason(rows, { seasonId: "36" }, reset)?.week).toBe(1);
  expect(currentTraceSeason(rows, {}, reset)).toBeNull();
});

it("reserves before downloading across concurrent instances and fails closed on RPC errors", async () => {
  state.usedToday = 99 * 1024 * 1024;
  vi.resetModules();
  const second = await import("./telemetry-storage");
  const blocked = vi.fn();
  const results = await Promise.all(Array.from({ length: 10 }, (_, i) => {
    const path = "concurrent-" + i;
    state.objects.set(path, Buffer.alloc(256 * 1024));
    return (i % 2 ? mod : second).downloadTelemetryBytes(path, "telemetry", blocked);
  }));
  expect(results.filter(Boolean)).toHaveLength(4);
  expect(state.usedToday).toBe(100 * 1024 * 1024);
  expect(blocked).toHaveBeenCalledTimes(6);
  expect(await second.downloadTelemetryBytes("rpc-error", "telemetry", blocked)).toBeNull();
  expect(blocked).toHaveBeenCalledTimes(7);
  expect(state.downloads).toHaveLength(4);
});
