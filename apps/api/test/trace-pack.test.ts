import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TracePackService } from "../src/services/trace-pack.js";

function packFor(runId: string): Record<string, unknown> {
  return {
    schemaVersion: "1.0.0",
    reportId: "TRACE-01-sponsored-order",
    packId: "S28",
    runId,
    order: { sdkOrderId: runId },
    manifest: { version: "1.0.0", sections: { order: "a".repeat(64) }, packDigest: "b".repeat(64) },
    verification: { passed: true },
  };
}

function writePack(content: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), "eurorollup-trace-"));
  const path = join(dir, "trace-pack.json");
  writeFileSync(path, JSON.stringify(content));
  return path;
}

describe("TRACE-01 trace pack service", () => {
  it("exposes the committed pack only for the traced run", () => {
    const path = writePack(packFor("order-1"));
    const service = new TracePackService({ tracePackPath: path });
    const result = service.getTrace("order-1");
    expect(result).not.toBeNull();
    expect(result?.packDigest).toBe("b".repeat(64));
    expect(result?.manifestVerified).toBe(true);
    expect(result?.pack["execution"]).toBeUndefined();
    expect(service.getTrace("order-2")).toBeNull();
  });

  it("matches the run/order identifiers case-insensitively", () => {
    const service = new TracePackService({ tracePackPath: writePack(packFor("ORDER-ABC")) });
    expect(service.getTrace("order-abc")?.pack["runId"]).toBe("ORDER-ABC");
  });

  it("reports missing configuration and incomplete packs without throwing", () => {
    const unconfigured = new TracePackService({ tracePackPath: null });
    expect(unconfigured.getTrace("x")).toBeNull();
    expect(unconfigured.status()).toMatchObject({ configured: false, present: false });
    const incomplete = new TracePackService({ tracePackPath: writePack({ runId: "r", complete: false, missingStage: "rollup", incompleteReason: "no blob yet", verification: { passed: false }, manifest: { version: "1", sections: {} } }) });
    const trace = incomplete.getTrace("r");
    expect(trace?.pack["missingStage"]).toBe("rollup");
    expect(incomplete.status()).toMatchObject({ present: true, missingStage: "rollup", reason: "no blob yet" });
  });

  it("returns null when the configured file is absent", () => {
    const service = new TracePackService({ tracePackPath: join(tmpdir(), "eurorollup-missing-trace-pack.json") });
    expect(service.getTrace("anything")).toBeNull();
    expect(service.status()).toMatchObject({ configured: true, present: false });
  });
});
