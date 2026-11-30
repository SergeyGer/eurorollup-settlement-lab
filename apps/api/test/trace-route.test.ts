import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createApiConfig, repositoryRoot } from "../src/config.js";

const tracePath = join(repositoryRoot(), "evidence", "s28", "trace-pack.json");
const pack = JSON.parse(readFileSync(tracePath, "utf8")) as Record<string, any>;

describe("TRACE-01 API route", () => {
  it("serves the committed trace pack for the traced run and leaves other runs 404", async () => {
    const config = createApiConfig({ dbFile: ":memory:", autoWorker: false, tracePackPath: tracePath });
    const ctx = await createApp({ config });
    try {
      await ctx.app.ready();
      const hit = await ctx.app.inject({ method: "GET", url: `/v1/traces/${encodeURIComponent(String(pack["runId"]))}` });
      expect(hit.statusCode).toBe(200);
      expect(hit.headers["x-trace-manifest-verified"]).toBe("true");
      const body = JSON.parse(hit.body) as Record<string, any>;
      expect(body["reportId"]).toBe("TRACE-01-sponsored-order");
      expect(body["manifest"]?.["packDigest"]).toBe(pack["manifest"]?.["packDigest"]);
      expect(body["verification"]?.["derivingVerifier"]?.["passed"]).toBe(true);
      const missing = await ctx.app.inject({ method: "GET", url: "/v1/traces/order-not-traced" });
      expect(missing.statusCode).toBe(404);
      expect((JSON.parse(missing.body) as Record<string, any>)["code"]).toBe("TRACE_NOT_FOUND");
    } finally {
      await ctx.close();
    }
  });
});
