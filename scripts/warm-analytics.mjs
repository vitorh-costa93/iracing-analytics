import fs from "node:fs/promises";
import path from "node:path";

// Explicit, bounded deployment preparation. No new recurring job and no secrets in output.
for (const filename of [".env.local", ".env.production.local"]) {
  try { for (const line of (await fs.readFile(filename, "utf8")).split(/\r?\n/)) {
    const match = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
    if (match) process.env[match[1]] ??= match[2].trim().replace(/^["']|["']$/g, "");
  } } catch { /* optional local environment */ }
}
const arg = name => { const index = process.argv.indexOf(name); return index < 0 ? null : process.argv[index + 1]; };
const base = new URL(arg("--base") || "https://iracing-analytics.vercel.app");
if (!["iracing-analytics.vercel.app", "localhost", "127.0.0.1"].includes(base.hostname)) throw new Error("Untrusted warm target");
if (base.username || base.password || (base.hostname === "iracing-analytics.vercel.app" && base.protocol !== "https:")) throw new Error("Unsafe warm target");
const manifest = arg("--manifest") || ".vercel/analytics-warm.json";
const verify = process.argv.includes("--verify");
const limit = Math.min(512, Math.max(1, Number(arg("--limit") || 256)));
const secret = process.env.IMPORT_KEY || process.env.CRON_SECRET;
const force = process.argv.includes("--refresh");
if (force && !secret) throw new Error("Warm secret unavailable");
// A small JSON response can require hundreds of Storage reads. Only prepare metadata.
const allowed = JSON.parse(await fs.readFile(new URL("../lib/analytics-warm-routes.json", import.meta.url), "utf8"));
const previous = verify ? JSON.parse(await fs.readFile(manifest, "utf8")) : null;
const routes = previous ? previous.discoveredRoutes ?? previous.results.map(row => row.route) : allowed;
const seen = new Set(routes.filter(route => allowed.includes(route)));
const queue = [...seen].slice(0, limit), results = [], capped = seen.size > limit;
const started = Date.now(); let bytes = 0;
async function request(route) {
  const start = performance.now();
  try {
    const response = await fetch(new URL(route, base), {
      headers: force ? { "x-analytics-warm": secret } : {}, signal: AbortSignal.timeout(120_000), cache: "no-store",
    });
    const text = await response.text();
    // Only origin work counts toward the byte budget: CDN HITs cost no Supabase egress.
    if (response.headers.get("x-vercel-cache") !== "HIT") bytes += Buffer.byteLength(text);
    const row = { route, ms: Math.round(performance.now() - start), status: response.status, bytes: Buffer.byteLength(text), cdn: response.headers.get("x-vercel-cache"), cache: response.headers.get("x-analytics-cache") };
    results.push(row);

    console.log(JSON.stringify(row));
  } catch { results.push({ route, ms: Math.round(performance.now() - start), status: 0 }); console.log(JSON.stringify({ route, status: 0 })); }
}
while (queue.length && bytes < 32 * 1024 * 1024 && Date.now() - started < 20 * 60_000) {
  await Promise.all(queue.splice(0, 2).map(request));
}
const times = results.map(row => row.ms).sort((a, b) => a - b);
const summary = { count: results.length, pending: queue.length, capped, bytes, p95: times[Math.max(0, Math.ceil(times.length * .95) - 1)], max: times.at(-1), over3s: results.filter(row => row.ms > 3000).length, errors: results.filter(row => row.status !== 200).length };
const output = verify ? manifest.replace(/\.json$/, "-verify.json") : manifest;
await fs.mkdir(path.dirname(output), { recursive: true });
await fs.writeFile(output, JSON.stringify({ measuredAt: new Date().toISOString(), summary, discoveredRoutes: [...seen], results }, null, 2));
console.log(JSON.stringify({ summary, manifest: output }));
if (summary.errors || summary.pending || summary.capped || (verify && summary.over3s)) process.exitCode = 1;
