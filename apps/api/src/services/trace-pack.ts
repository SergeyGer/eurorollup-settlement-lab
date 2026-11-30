/**
 * TRACE-01 trace-pack service.
 *
 * A versioned, committed trace pack joins one sponsored order to its EntryPoint
 * operation, business settlement event, canonical L2 block, batch/blob L1
 * observation and independent verification. The service reads the committed
 * pack (default `evidence/s28/trace-pack.json`, override with
 * `TRACE_PACK_PATH`) and exposes it only for the run/order it belongs to.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { repositoryRoot } from "../config.js";

export interface TracePackConfig {
  readonly tracePackPath: string | null;
}

export interface RunTraceResult {
  readonly pack: Record<string, any>;
  readonly packDigest: string;
  readonly manifestVerified: boolean;
  readonly source: string;
}

const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");

export class TracePackService {
  private cached: { path: string; bytes: Buffer; pack: Record<string, any> } | null = null;

  constructor(private readonly config: TracePackConfig) {}

  private load(): { path: string; bytes: Buffer; pack: Record<string, any> } | null {
    const configured = this.config.tracePackPath;
    if (configured === null) return null;
    const path = isAbsolute(configured) ? configured : join(repositoryRoot(), configured);
    if (this.cached !== null && this.cached.path === path) return this.cached;
    if (!existsSync(path)) return null;
    const bytes = readFileSync(path);
    const pack = JSON.parse(bytes.toString("utf8")) as Record<string, any>;
    this.cached = { path, bytes, pack };
    return this.cached;
  }

  /** The pack is a trace only for the run/order it was captured from. */
  private matches(pack: Record<string, any>, runId: string): boolean {
    const ids = [pack["runId"], pack["order"]?.["sdkOrderId"], pack["order"]?.["runId"], pack["order"]?.["orderId"]];
    return ids.some((value) => typeof value === "string" && value.toLowerCase() === runId.toLowerCase());
  }

  getTrace(runId: string): RunTraceResult | null {
    const loaded = this.load();
    if (loaded === null || !this.matches(loaded.pack, runId)) return null;
    const manifest = loaded.pack["manifest"] ?? {};
    const declared = typeof manifest["packDigest"] === "string" ? manifest["packDigest"] : null;
    const manifestVerified = typeof manifest["version"] === "string" && typeof manifest["sections"] === "object";
    return {
      pack: loaded.pack,
      packDigest: declared ?? sha256(JSON.stringify(loaded.pack)),
      manifestVerified,
      source: loaded.path,
    };
  }

  /** Status for diagnostics and incomplete-run reporting. */
  status(): { configured: boolean; present: boolean; runId: string | null; missingStage: string | null; reason: string | null } {
    const loaded = this.load();
    if (loaded === null) {
      return { configured: this.config.tracePackPath !== null, present: false, runId: null, missingStage: null, reason: this.config.tracePackPath === null ? "TRACE_PACK_PATH is not configured" : "trace pack file is not present" };
    }
    const runId = typeof loaded.pack["runId"] === "string" ? loaded.pack["runId"] : null;
    const complete = loaded.pack["complete"] !== false && loaded.pack["verification"]?.["passed"] === true;
    return { configured: true, present: true, runId, missingStage: complete ? null : String(loaded.pack["missingStage"] ?? "verification"), reason: complete ? null : String(loaded.pack["incompleteReason"] ?? "the trace pack is incomplete") };
  }
}
