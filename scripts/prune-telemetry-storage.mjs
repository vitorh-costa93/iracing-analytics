import { createClient } from "@supabase/supabase-js";

const TARGET_BYTES = 420 * 1024 * 1024; // 420 MiB
const BUCKET = "telemetry";
const apply = process.argv.includes("--apply");

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const db = createClient(url, key, { auth: { persistSession: false } });

async function fetchAll(table, columns, filterFn) {
  const rows = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    let q = db.from(table).select(columns).range(from, from + pageSize - 1);
    if (filterFn) q = filterFn(q);
    const { data, error } = await q;
    if (error) throw error;
    if (!data?.length) break;
    rows.push(...data);
    if (data.length < pageSize) break;
  }
  return rows;
}

async function listBucketObjects(prefix = "") {
  const objects = [];
  const queue = [prefix];
  while (queue.length > 0) {
    const dir = queue.shift();
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await db.storage.from(BUCKET).list(dir, { limit: 1000, offset });
      if (error) throw error;
      if (!data?.length) break;
      for (const item of data) {
        const fullPath = dir ? `${dir}/${item.name}` : item.name;
        if (item.id === null) {
          queue.push(fullPath);
        } else {
          const size = Number(item.metadata?.size ?? 0);
          objects.push({ path: fullPath, size, createdAt: item.created_at ?? "" });
        }
      }
      if (data.length < 1000) break;
    }
  }
  return objects;
}

const { data: seasons, error: seasonErr } = await db.from("v_season_summary").select("season_id,season_name");
if (seasonErr) throw seasonErr;
const currentSeasonId = [...(seasons ?? [])].sort((a, b) => Number(b.season_id) - Number(a.season_id))[0]?.season_id ?? null;

const [laps, sessions, objects] = await Promise.all([
  fetchAll("laps", "id,car_id,track_id,lap_time,clean,telemetry_path,created_at,garage61_payload", (q) => q.not("telemetry_path", "is", null)),
  fetchAll("driving_sessions", "garage61_event_id,garage61_session_id,season_id,session_type"),
  listBucketObjects(""),
]);

const sessionByKey = new Map();
for (const s of sessions) {
  sessionByKey.set(`${s.garage61_event_id}:${s.garage61_session_id}`, s);
}

const lapByPath = new Map();
const currentCleanByCtx = new Map();
const olderCleanByCtx = new Map();
const protectedPaths = new Set();

for (const lap of laps) {
  const p = String(lap.telemetry_path ?? "");
  if (!p) continue;
  const payload = lap.garage61_payload ?? {};
  const sess = sessionByKey.get(`${payload.event}:${payload.nativeSession}`);
  const seasonId = sess?.season_id ?? (payload.season?.id ? String(payload.season.id) : null);
  const isCurrentSeason = currentSeasonId !== null && String(seasonId) === String(currentSeasonId);
  const isRace = sess?.session_type === 3 || payload.sessionType === "Race";
  const lapTime = Number(lap.lap_time);
  const clean = Boolean(lap.clean) && Number.isFinite(lapTime) && lapTime > 0;
  const ctxKey = `${lap.car_id}:${lap.track_id}`;

  lapByPath.set(p, { id: lap.id, isCurrentSeason, isRace, createdAt: lap.created_at ?? "" });

  if (isCurrentSeason && isRace) {
    protectedPaths.add(p);
  }
  if (clean) {
    const map = isCurrentSeason ? currentCleanByCtx : olderCleanByCtx;
    if (!map.has(ctxKey)) map.set(ctxKey, []);
    map.get(ctxKey).push({ path: p, lapTime });
  }
}

for (const list of currentCleanByCtx.values()) {
  list.sort((a, b) => a.lapTime - b.lapTime);
  for (const item of list.slice(0, 12)) protectedPaths.add(item.path);
}
for (const list of olderCleanByCtx.values()) {
  list.sort((a, b) => a.lapTime - b.lapTime);
  if (list[0]) protectedPaths.add(list[0].path);
}

const totalBytes = objects.reduce((sum, o) => sum + o.size, 0);
const candidates = objects
  .filter((o) => !protectedPaths.has(o.path))
  .map((o) => {
    const meta = lapByPath.get(o.path);
    const tier = !meta ? 0 : !meta.isCurrentSeason ? (meta.isRace ? 2 : 1) : 3;
    const ts = meta?.createdAt || o.createdAt || "";
    return { ...o, tier, ts, lapId: meta?.id ?? null };
  })
  .sort((a, b) => a.tier - b.tier || a.ts.localeCompare(b.ts));

const toDelete = [];
let projectedBytes = totalBytes;
for (const item of candidates) {
  if (projectedBytes <= TARGET_BYTES) break;
  toDelete.push(item);
  projectedBytes -= item.size;
}

const mb = (bytes) => `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
console.log(JSON.stringify({
  mode: apply ? "apply" : "dry-run",
  currentSeasonId,
  objectCount: objects.length,
  protectedCount: protectedPaths.size,
  totalBefore: mb(totalBytes),
  candidateCount: candidates.length,
  selectedForDelete: toDelete.length,
  reclaimable: mb(totalBytes - projectedBytes),
  totalAfter: mb(projectedBytes),
}, null, 2));

if (apply && toDelete.length > 0) {
  for (let i = 0; i < toDelete.length; i += 100) {
    const batch = toDelete.slice(i, i + 100);
    const paths = batch.map((b) => b.path);
    const { error: rmErr } = await db.storage.from(BUCKET).remove(paths);
    if (rmErr) throw rmErr;
    const lapIds = batch.map((b) => b.lapId).filter(Boolean);
    if (lapIds.length > 0) {
      const { error: updErr } = await db.from("laps").update({ telemetry_path: null }).in("id", lapIds);
      if (updErr) throw updErr;
    }
  }
  console.log(`Deleted ${toDelete.length} storage objects and cleared telemetry_path on matching laps.`);
}
