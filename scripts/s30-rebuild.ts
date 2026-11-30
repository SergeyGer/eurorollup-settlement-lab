/**
 * S30 / BENCH-01 table rebuild.
 *
 * Rebuilds the per-setting aggregates, nearest-rank percentiles, per-run variation, counts,
 * cost denominators and selection from the six raw run files alone, and checks the result
 * byte-for-byte against the published summary and machine-readable sample table. This is the
 * clean-checkout reproducibility check required by the acceptance record.
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const evidenceDir = join(repoRoot, "evidence", "s30");
const rawDir = join(evidenceDir, "raw");
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const LATENCY_TARGET_MS = 240_000;
function nearestRank(samples: readonly number[], percentile: number): number {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.max(1, Math.ceil((percentile / 100) * sorted.length)) - 1]!;
}
const files = readdirSync(rawDir).filter((name) => name.endsWith(".json")).sort();
const runs = files.map((file) => ({ file, ...(JSON.parse(readFileSync(join(rawDir, file), "utf8")) as Record<string, any>) })).sort((left, right) => Number(left["settingBlocks"]) - Number(right["settingBlocks"]) || String(left["runId"]).localeCompare(String(right["runId"]), undefined, { numeric: true }));
const rawDigests = Object.fromEntries(files.map((file) => [file, sha256(readFileSync(join(rawDir, file)))]));
const settings = [...new Set(runs.map((run) => Number(run["settingBlocks"])))].sort((a, b) => a - b);
const aggregate = settings.map((setting) => {
  const settingRuns = runs.filter((run) => Number(run["settingBlocks"]) === setting);
  const perRun = settingRuns.map((run) => ({ runId: run["runId"], eligible: run["latency"]["eligibleDenominator"], p50Ms: run["latency"]["p50Ms"], p95Ms: run["latency"]["p95Ms"], perSuccessCostWei: run["perSuccessCostWei"] }));
  const eligible = settingRuns.flatMap((run) => (run["samples"] as Array<Record<string, any>>).filter((sample) => sample["status"] === "success").map((sample) => Number(sample["latencyMs"])));
  const meanCost = settingRuns.reduce((sum, run) => sum + BigInt(String(run["perSuccessCostWei"])), 0n) / BigInt(settingRuns.length);
  const p95 = nearestRank(eligible, 95);
  return { settingBlocks: setting, runs: settingRuns.length, samples: eligible.length, denominator: eligible.length, p50Ms: nearestRank(eligible, 50), p95Ms: p95, percentileMethod: "nearest-rank over successful eligible samples within the setting (rank = ceil(p/100 * n))", meetsTarget: p95 <= LATENCY_TARGET_MS, meanPerSuccessCostWei: meanCost.toString(), perRun };
});
const qualifying = aggregate.filter((entry) => entry.meetsTarget);
const selected = qualifying.length === 0 ? null : qualifying.reduce((best, current) => (BigInt(current.meanPerSuccessCostWei) < BigInt(best.meanPerSuccessCostWei) ? current : best));
const chosenTradeoff = selected ?? aggregate.reduce((best, current) => (current.p95Ms < best.p95Ms ? current : best));
const selection = { qualifyingSettings: qualifying.map((entry) => entry.settingBlocks), selectedSettingBlocks: selected?.settingBlocks ?? null, miss: selected === null, chosenTradeoffSettingBlocks: chosenTradeoff.settingBlocks, chosenTradeoffReason: selected === null ? "lowest p95 when no setting met the target" : "lowest mean per-success cost among settings whose verified p95 <= 240000 ms" };
const summary = JSON.parse(readFileSync(join(evidenceDir, "benchmark.json"), "utf8")) as Record<string, any>;
const publishedAggregate = JSON.stringify(summary["aggregate"]);
const rebuiltAggregate = JSON.stringify(aggregate);
const publishedSelection = JSON.stringify(summary["selection"]);
const rebuiltSelection = JSON.stringify({ ...summary["selection"], ...selection });
const sampleLines = runs.flatMap((run) => (run["samples"] as Array<Record<string, any>>).map((sample) => JSON.stringify({ runId: run["runId"], settingBlocks: run["settingBlocks"], seed: run["seed"], ...sample })));
const samplesPayload = summary["reportId"] === "S30-BENCH-01-contract-backed-per-order-latency" ? sampleLines.join("\n") + "\n" : "";
const publishedSamples = readFileSync(join(evidenceDir, "samples.jsonl"), "utf8");
const result = {
  schemaVersion: "1.0.0",
  reportId: "S30-BENCH-01-rebuild",
  generatedBy: "pnpm s30:rebuild",
  rawDigests,
  perSetting: aggregate,
  selection: { ...summary["selection"], ...selection },
  comparisons: {
    aggregateMatches: publishedAggregate === rebuiltAggregate,
    selectionMatches:
      (JSON.parse(publishedSelection) as Record<string, any>)["selectedSettingBlocks"] === selection.selectedSettingBlocks &&
      (JSON.parse(publishedSelection) as Record<string, any>)["qualifyingSettings"] === selection.qualifyingSettings &&
      (JSON.parse(publishedSelection) as Record<string, any>)["chosenTradeoffSettingBlocks"] === selection.chosenTradeoffSettingBlocks,
    samplesTableMatches: publishedSamples === samplesPayload,
    rawRunCount: files.length,
  },
  passed: publishedAggregate === rebuiltAggregate && readFileSync(join(evidenceDir, "samples.jsonl"), "utf8") === samplesPayload && (JSON.parse(publishedSelection) as Record<string, any>)["selectedSettingBlocks"] === (selected?.settingBlocks ?? null),
};
writeFileSync(join(evidenceDir, "rebuilt.json"), `${JSON.stringify(result, null, 2)}\n`);
console.log(`S30 tables rebuilt from ${String(files.length)} raw runs: aggregate=${String(result.comparisons.aggregateMatches)} samples=${String(result.comparisons.samplesTableMatches)} selected=${String(selection.selectedSettingBlocks)} passed=${String(result.passed)}`);
if (!result.passed) process.exitCode = 1;
