import { createHash } from "node:crypto";
import { cachedQuery } from "./cache";
import { currentTraceSeason, telemetryCalendar, type TraceContext } from "./telemetry-calendar";
import { gunzipSync, gzipSync } from "node:zlib";
import { supabaseAdmin } from "@/lib/supabase-admin";

// Single entry point for reading/writing lap telemetry in Storage. PERMANENT GUARD-RAIL (CLAUDE.md
// "Non-negotiable rules" #7): every download is counted in telemetry_download_usage and refused once
// today's total reaches the budget below. The org already hit the free-tier "Cached Egress" quota
// twice (08/09 and 23/09/2026); after the second time there is no further grace period, so the next
// overage restricts every project in the org (including the clinic app). Do not raise this budget,
// or add a Storage read that bypasses this module, without the user's explicit request.
// 100 MB/day ~= 3.1 GB per 30-day cycle, under the 5 GB quota with room for the other buckets.
export const TELEMETRY_DAILY_DOWNLOAD_BUDGET_BYTES = 100 * 1024 * 1024;

const TEXT_CACHE_MAX_ENTRIES = 60; // ~800 KB of CSV each -> <= ~50 MB per warm instance
const textCache = new Map<string, { text: string; priorityUntil: number }>();
type ReadResult = { text: string | null; blocked: boolean };
const pending = new Map<string, Promise<ReadResult>>();

function remember(key: string, text: string, priorityUntil = 0) {
  textCache.delete(key);
  textCache.set(key, { text, priorityUntil });
  if (textCache.size <= TEXT_CACHE_MAX_ENTRIES) return;
  const now = Date.now();
  // Keep a small rotating space for history without letting a historical comparison
  // evict the entire active working set. No increase in the 60-entry memory cap.
  const cold = [...textCache].filter(([, item]) => item.priorityUntil <= now);
  textCache.delete(cold.length > 12 ? cold[0][0] : textCache.keys().next().value!);
}

async function downloadedToday(): Promise<number> {
  const today = new Date().toISOString().slice(0, 10);
  const { data, error } = await supabaseAdmin.from("telemetry_download_usage").select("bytes").eq("day", today).maybeSingle();
  if (error) throw error;
  return Number(data?.bytes ?? 0);
}

async function record(bytes: number, blocked = false) {
  const { error } = await supabaseAdmin.rpc("record_telemetry_download", { p_bytes: bytes, p_blocked: blocked });
  if (error) console.error("record_telemetry_download failed:", error);
}

const isGzip = (bytes: Buffer) => bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;

// Raw stored bytes (possibly gzip), budget-enforced. Returns null when the budget is exhausted or the
// object can't be fetched -- callers already treat a missing trace as "not available".
export async function downloadTelemetryBytes(path: string, bucket = "telemetry", onBlocked?: () => void): Promise<Buffer | null> {
  let used: number;
  try { used = await downloadedToday(); } catch (error) { console.error("telemetry budget check failed:", error); return null; }
  if (used >= TELEMETRY_DAILY_DOWNLOAD_BUDGET_BYTES) {
    onBlocked?.();
    await record(0, true);
    console.warn(`telemetry download refused: daily budget reached (${used} bytes)`);
    return null;
  }
  const { data, error } = await supabaseAdmin.storage.from(bucket).download(path);
  if (error || !data) return null;
  const bytes = Buffer.from(await data.arrayBuffer());
  await record(bytes.length);
  return bytes;
}

// Data Cache stores only compressed, versioned content. An ordinary lap sync
// changes the selectors, not the immutable samples of a previously stored lap.
async function loadTrace(key: string, path: string, bucket: string, version?: string, context?: TraceContext): Promise<ReadResult> {
  const reference = bucket === "telemetry-references" && !!version;
  const active = context && bucket === "telemetry"
    ? await telemetryCalendar().then(rows => currentTraceSeason(rows, context)).catch(() => null) : null;
  let blocked = false;
  let download: Promise<Buffer | null> | undefined;
  const read = () => download ??= downloadTelemetryBytes(path, bucket, () => { blocked = true; });
  let bytes: Buffer | null;
  let decoded: string | undefined;
  if (active || reference) {
    const hash = createHash("sha256").update(key).digest("hex");
    try {
      const packed = await cachedQuery(["trace-gzip-v1", active?.id ?? "reference", hash], async () => {
        const raw = await read();
        if (!raw?.length) throw new Error("Trace unavailable");
        const compressed = isGzip(raw) ? raw : gzipSync(raw);
        // Leave room for base64 and JSON. Oversized files remain readable on demand.
        if (compressed.length > 700 * 1024) throw new Error("Trace too large for shared cache");
        decoded = (isGzip(raw) ? gunzipSync(raw) : raw).toString("utf8");
        if (!decoded.trim()) throw new Error("Empty trace");
        return compressed.toString("base64");
      }, { tags: [], revalidate: 91 * 86400 });
      bytes = Buffer.from(packed, "base64");
    } catch {
      // A cache outage or rejected value must never charge the same download twice.
      bytes = await read();
    }
  } else bytes = await read();
  if (!bytes?.length) return { text: null, blocked };
  let text: string;
  try { text = decoded ?? (isGzip(bytes) ? gunzipSync(bytes) : bytes).toString("utf8"); }
  catch { return { text: null, blocked }; }
  if (!text.trim()) return { text: null, blocked };
  remember(key, text, active?.seasonEnd ?? (reference ? Date.now() + 86400000 : 0));
  return { text, blocked };
}

export async function readTelemetryText(path: string, bucket = "telemetry", version?: string, onBlocked?: () => void, context?: TraceContext): Promise<string | null> {
  const key = `${bucket}/${path}${version ? `?version=${version}` : ""}`;
  const hit = textCache.get(key);
  if (hit) { remember(key, hit.text, hit.priorityUntil); return hit.text; }
  let work = pending.get(key);
  if (!work) {
    work = loadTrace(key, path, bucket, version, context).finally(() => pending.delete(key));
    pending.set(key, work);
  }
  const result = await work;
  if (result.blocked) onBlocked?.();
  return result.text;
}

// Stores a lap CSV fetched live from Garage61 -- always gzip, the same format the backfill writes, so
// a live fallback never reverts a lap to an uncompressed .csv (that used to start a recompress loop).
export async function storeTelemetryCsv(trackId: number | string, lapId: string, csv: string) {
  const path = `laps/${trackId}/${lapId}.csv.gz`;
  const { error: uploadError } = await supabaseAdmin.storage.from("telemetry").upload(path, gzipSync(Buffer.from(csv, "utf8"), { level: 9 }), { contentType: "application/gzip", upsert: true });
  if (uploadError) return null;
  await supabaseAdmin.from("laps").update({ telemetry_path: path }).eq("id", lapId);
  remember(`telemetry/${path}`, csv);
  return path;
}

// 28/09/2026: "Race Debrief tá mostrando corrida sem telemetria, mas a Semana Ativa tem" -- app/api/
// garage61/laps/[id]/telemetry/route.ts already had this storage-first-with-live-fallback (a Telemetry
// Lab page view fetches Garage61 directly for a lap the sync hasn't reached yet, and stores it so the
// NEXT view is already fast), which is exactly why viewing a car/track in Semana Ativa can make its
// telemetry "appear" -- but Race Debrief only ever read laps.telemetry_path and skipped a lap outright
// when it was still null, never trying the same live fallback. This factors that route's own fallback
// out so Race Debrief (and anywhere else) can reuse it instead of only reading what's already stored.
// Doesn't touch the Storage egress budget above (a live Garage61 fetch isn't a Storage download).
export async function readOrFetchTelemetryText(lapId: string, trackId: number | string | null, telemetryPath: string | null, context?: TraceContext, onBlocked?: () => void): Promise<string | null> {
  if (telemetryPath) {
    const stored = await readTelemetryText(telemetryPath, "telemetry", undefined, onBlocked, context);
    if (stored) return stored;
  }
  if (lapId.startsWith('ira_')) return null;
  const token = process.env.GARAGE61_API_TOKEN;
  if (!token) return null;
  try {
    const response = await fetch(`https://garage61.net/api/v1/laps/${encodeURIComponent(lapId)}/csv`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "text/csv" },
      cache: "no-store",
    });
    if (!response.ok) return null;
    const csv = await response.text();
    if (trackId !== null && !telemetryPath) await storeTelemetryCsv(trackId, lapId, csv);
    return csv;
  } catch { return null; }
}
