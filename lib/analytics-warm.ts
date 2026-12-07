import { supabaseAdmin } from "@/lib/supabase-admin";
import { analyticsWarmPlan } from "@/lib/analytics-warm-plan";

// Never use a request Host/Origin to send the server secret.
const ORIGIN = "https://iracing-analytics.vercel.app";
const ALLOWED = /^\/api\/(?:dashboard\/(?:overview|report)|telemetry\/(?:active-week|plan|race-debrief|race-field|reference)|setup\/(?:inventory|library))(?:\?|$)/;
export const ANALYTICS_SEEDS = [
  "/api/dashboard/overview", "/api/telemetry/active-week", "/api/telemetry/plan",
  "/api/telemetry/race-debrief",
  ...["week", "season"].flatMap(scope => ["formula", "gt3", "imsa"].map(segment => `/api/dashboard/report?scope=${scope}&segment=${segment}`)),
];

/** Dispatch into its own 300s function; ingest itself has only a 30s lifetime. */
export async function scheduleAnalyticsWarm() {
  const secret = process.env.IMPORT_KEY || process.env.CRON_SECRET;
  if (!secret || process.env.VERCEL_ENV !== "production") return;
  const response = await fetch(ORIGIN + "/api/analytics/prepare", {
    method: "POST", headers: { "x-analytics-warm": secret }, signal: AbortSignal.timeout(5_000),
  });
  await response.arrayBuffer();
}

/** Coalesced after writes: at most 8 known stale variants, 2 at once, once per 5 min.
 * Each refresh also consumes the DB's global 128/day refresh budget. No extra cron.
 */
export async function warmAnalytics() {
  const secret = process.env.IMPORT_KEY || process.env.CRON_SECRET;
  if (!secret || process.env.VERCEL_ENV !== "production") return;
  const { data: allowed, error } = await supabaseAdmin.rpc("claim_analytics_cache_warm");
  if (error || !allowed) return;
  const { data: rows, error: readError } = await supabaseAdmin.from("analytics_response_cache")
    .select("route,generated_at,refresh_after").order("generated_at", { ascending: false }).limit(512);
  if (readError) return;
  // Comparações podem ler centenas de voltas históricas; só carregá-las sob demanda.
  const routes = analyticsWarmPlan((rows ?? []).filter(row => ALLOWED.test(row.route)));
  const deadline = Date.now() + 220_000;
  for (let index = 0; index < 8 && index < routes.length && Date.now() < deadline; index += 2) {
    await Promise.allSettled(routes.slice(index, index + 2).map(async route => {
      const response = await fetch(ORIGIN + route, {
        headers: { "x-analytics-warm": secret }, cache: "no-store", signal: AbortSignal.timeout(Math.min(50_000, deadline - Date.now())),
      });
      await response.arrayBuffer();
      if (!response.ok) console.warn("analytics warm failed", response.status);
    }));
  }
}
