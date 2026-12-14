import { CACHE_TAGS, cachedQuery } from "@/lib/cache";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { telemetryWindow, type TelemetrySeason } from "./telemetry-season";

let pending: Promise<TelemetrySeason[]> | undefined;

// Cache the official starts, not the selected season. Re-evaluate at every rollover.
export function telemetryCalendar() {
  pending ??= cachedQuery(["comparison-calendar"], async () => {
    const { data, error } = await supabaseAdmin.from("v_season_calendar").select("season_id,season_name,season_start");
    if (error) throw error;
    return data ?? [];
  }, { tags: [CACHE_TAGS.results], revalidate: 300 }).finally(() => { pending = undefined; });
  return pending;
}

export type TraceContext = { seasonId?: string | number | null; startTime?: string | null };

export function currentTraceSeason(calendar: TelemetrySeason[], context: TraceContext, now = Date.now()) {
  const active = telemetryWindow(calendar, now);
  if (!active) return null;
  const seasonId = context.seasonId ?? telemetryWindow(calendar, Date.parse(context.startTime ?? ""))?.id;
  return String(seasonId) === active.id ? active : null;
}
