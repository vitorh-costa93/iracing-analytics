import { afterEach, expect, it, vi } from "vitest";
import { readReservedObject } from "./reserved-object";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("binds the transfer to the reserved version and size and rejects unsafe paths", async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.invalid");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test");
  const fetcher = vi.fn().mockResolvedValueOnce(new Response("abc", { headers: { etag: "v1" } }))
    .mockResolvedValueOnce(new Response("abc", { headers: { etag: "v2" } }))
    .mockResolvedValueOnce(new Response("ab", { headers: { etag: "v1" } }));
  vi.stubGlobal("fetch", fetcher);
  const read = (path = "laps/a") => readReservedObject("telemetry", path, 3, "v1");
  expect((await read())?.toString()).toBe("abc");
  expect(fetcher.mock.calls[0][1]).toMatchObject({ redirect: "error", headers: { "If-Match": "v1", Range: "bytes=0-2" } });
  expect(await read()).toBeNull();
  expect(await read()).toBeNull();
  expect(await read("../other")).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(3);
});
