import { trackStorage } from "./analytics-metrics";

// Keep the service credential on the configured origin and bind reads to the reserved version.
export async function readReservedObject(bucket: string, path: string, size: number, etag: string) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const parts = path.split("/");
  if (!key || !["telemetry", "telemetry-references"].includes(bucket) ||
      parts.some(part => !part || part === "." || part === "..") ||
      !Number.isSafeInteger(size) || size <= 0 || !etag) return null;
  const url = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/authenticated/${bucket}/${parts.map(encodeURIComponent).join("/")}`;
  const response = await fetch(url, {
    cache: "no-store", redirect: "error",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "If-Match": etag, Range: `bytes=0-${size - 1}` },
  });
  if (!response.ok || response.headers.get("etag") !== etag ||
      (response.headers.has("content-length") && Number(response.headers.get("content-length")) !== size)) {
    await response.body?.cancel();
    return null;
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  trackStorage(bytes.length);
  return bytes.length === size ? bytes : null;
}
