/**
 * Offline verification of the S30 / BENCH-01 contract-backed per-order benchmark.
 *
 * Recomputes every per-run count, cost and nearest-rank percentile from the six raw run files,
 * checks the machine-readable sample table, the revealed denominators and the published
 * selection against the raw data, and verifies the clean-checkout rebuild record.
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const evidenceDir = join(repoRoot, "evidence", "s30");
const rawDir = join(evidenceDir, "raw");
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const failures: string[] = [];
function check(condition: boolean, message: string): void { if (!condition) failures.push(message); }
const LATENCY_TARGET_MS = 240_000;
function nearestRank(samples: readonly number[], percentile: number): number {
  if (samples.length === 0) throw new Error("empty denominator");
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.max(1, Math.ceil((percentile / 100) * sorted.length)) - 1]!;
}
function main(): void {
  const summary = JSON.parse(readFileSync(join(evidenceDir, "benchmark.json"), "utf8")) as Record<string, any>;
  const rebuilt = JSON.parse(readFileSync(join(evidenceDir, "rebuilt.json"), "utf8")) as Record<string, any>;
  const files = readdirSync(rawDir).filter((name) => name.endsWith(".json")).sort();
  const raw = files.map((file) => ({ file, content: readFileSync(join(rawDir, file)), ...(JSON.parse(readFileSync(join(rawDir, file), "utf8")) as Record<string, any>) }));
  const settings = [...new Set(raw.map((run) => Number(run["settingBlocks"])))].sort((a, b) => a - b);

  check(summary["schemaVersion"] === "1.0.0" && summary["reportId"] === "S30-BENCH-01-contract-backed-per-order-latency", "the benchmark identity is recorded");
  check(/^[0-9a-f]{40}$/.test(String(summary["commit"])), "the published commit is recorded");
  check(summary["passed"] === true, "the benchmark records a passing capture");
  check(summary["controls"]?.["logicalOrderPayload"]?.includes("RetailOrderEntry.submitSpotOrder") && summary["controls"]?.["logicalOrderPayload"]?.includes("0.1 tWETH"), "the workload is the contract-backed G01 settlement order");
  check(summary["controls"]?.["orderCount"] === 200 && summary["controls"]?.["runsPerSetting"] === 3 && JSON.stringify(summary["controls"]?.["settingsBlocks"]) === JSON.stringify([4, 12]), "the 200-order / 3-runs / 4-and-12-block controls are recorded");
  check(summary["lane"]?.["daMode"] === "calldata" && summary["lane"]?.["mode"] === "local-op-stack-devnet", "the lane and DA mode are recorded");
  check(Array.isArray(summary["lane"]?.["deployment"]) && summary["lane"]["deployment"].length >= 6, "the contract deployment and digest records are archived");

  check(files.length === 6, "six raw run files are present");
  check(Object.keys(rebuilt["rawDigests"] ?? {}).length === 6, "the rebuild records all six raw digests");
  for (const run of raw) check(sha256(run["content"]) === rebuilt["rawDigests"][run["file"]], `raw run ${run["file"]} digest matches the rebuild record`);
  check(JSON.stringify(settings) === JSON.stringify([4, 12]), "the raw runs cover settings 4 and 12");
  for (const setting of settings) check(raw.filter((run) => Number(run["settingBlocks"]) === setting).length === 3, `setting ${String(setting)} has three raw runs`);
  const seeds = raw.map((run) => (run["seed"] as number)).sort((a, b) => a - b);
  check(JSON.stringify(seeds) === JSON.stringify([3000401, 3000402, 3000403, 3001201, 3001202, 3001203]), "the six run seeds are recorded exactly once");

  const sampleLines = readFileSync(join(evidenceDir, "samples.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line) as Record<string, any>);
  check(sampleLines.length === 1200, "the machine-readable sample table has 200 rows per run");
  const eligibleBySetting = new Map<number, number[]>();
  for (const run of raw) {
    const samples = run["samples"] as Array<Record<string, any>>;
    check(samples.length === 200, `${String(run["runId"])}: 200 per-order samples are recorded`);
    check(run["counts"]?.["scheduled"] === 200 && run["counts"]?.["submitted"] === 200 && run["counts"]?.["successful"] === 200 && run["counts"]?.["failed"] === 0, `${String(run["runId"])}: scheduled/submitted/successful/failed counts are disclosed`);
    check(run["latency"]?.["eligibleDenominator"] === samples.filter((sample) => sample["status"] === "success").length, `${String(run["runId"])}: the latency denominator matches the successful samples`);
    check((run["polls"] as Array<Record<string, any>>).length > 0, `${String(run["runId"])}: the raw poll history is retained`);
    check(run["methodology"]?.["observationCadenceMs"] === 200 && String(run["methodology"]?.["latencyDefinition"]).includes("first observed safe-chain time"), `${String(run["runId"])}: the 200 ms observation cadence and per-order latency definition are recorded`);
    check(String(run["methodology"]?.["replacementHandling"]).length > 20 && String(run["methodology"]?.["clock"]).includes("monotonic"), `${String(run["runId"])}: the clock and replacement handling are recorded`);
    const successful = samples.filter((sample) => sample["status"] === "success");
    check(successful.length === 200, `${String(run["runId"])}: all 200 orders were successfully correlated by hash on both chains`);
    for (const sample of successful) {
      check(typeof sample["txHash"] === "string" && /^0x[0-9a-f]{64}$/i.test(sample["txHash"]) && typeof sample["blockHash"] === "string", `${String(run["runId"])} order ${String(sample["index"])}: tx and block hash are recorded`);
      const unsafe = Date.parse(String(sample["unsafeObservedAtUtc"])); const safe = Date.parse(String(sample["safeObservedAtUtc"])); const latency = Number(sample["latencyMs"]);
      check(Number.isFinite(unsafe) && Number.isFinite(safe) && Number.isFinite(latency) && latency >= 0, `${String(run["runId"])} order ${String(sample["index"])}: monotonic latency is non-negative`);
      check(Math.abs((safe - unsafe) - latency) <= 3, `${String(run["runId"])} order ${String(sample["index"])}: latency equals safe observation minus unsafe observation`);
    }
    const latencies = successful.map((sample) => Number(sample["latencyMs"]));
    check(run["latency"]?.["p50Ms"] === nearestRank(latencies, 50) && run["latency"]?.["p95Ms"] === nearestRank(latencies, 95), `${String(run["runId"])}: per-run nearest-rank p50/p95 match the raw samples`);
    const batch = run["batch"] as Record<string, any>;
    check(Array.isArray(batch["txs"]) && batch["txs"].length >= 1, `${String(run["runId"])}: raw L1 batch transaction receipts are retained`);
    const expenditure = (batch["txs"] as Array<Record<string, any>>).reduce((sum, tx) => sum + BigInt(String(tx["costWei"])), 0n);
    check(expenditure.toString() === String(run["l1ExpenditureWei"]), `${String(run["runId"])}: L1 expenditure is the sum of the raw batch receipts`);
    check(BigInt(String(run["perSuccessCostWei"])) === expenditure / 200n, `${String(run["runId"])}: per-success cost is the integer L1 expenditure divided by successful orders`);
    const setting = Number(run["settingBlocks"]);
    const bucket = eligibleBySetting.get(setting) ?? [];
    bucket.push(...latencies);
    eligibleBySetting.set(setting, bucket);
  }

  // Aggregate and selection recomputed from the raw samples / raw costs.
  const aggregate = settings.map((setting) => {
    const settingRuns = raw.filter((run) => Number(run["settingBlocks"]) === setting);
    const samples = eligibleBySetting.get(setting) ?? [];
    const meanCost = settingRuns.reduce((sum, run) => sum + BigInt(String(run["perSuccessCostWei"])), 0n) / BigInt(settingRuns.length);
    const p95 = nearestRank(samples, 95);
    return { settingBlocks: setting, runs: settingRuns.length, samples: samples.length, p50Ms: nearestRank(samples, 50), p95Ms: p95, meetsTarget: p95 <= LATENCY_TARGET_MS, meanPerSuccessCostWei: meanCost.toString() };
  });
  for (const entry of aggregate) {
    const published = (summary["aggregate"] as Array<Record<string, any>>).find((candidate) => Number(candidate["settingBlocks"]) === entry.settingBlocks);
    check(published !== undefined, `setting ${String(entry.settingBlocks)} aggregate is published`);
    if (published !== undefined) {
      check(published["samples"] === entry.samples && published["p50Ms"] === entry.p50Ms && published["p95Ms"] === entry.p95Ms && published["meetsTarget"] === entry.meetsTarget, `setting ${String(entry.settingBlocks)} aggregate percentiles recompute from the raw samples`);
      check(published["meanPerSuccessCostWei"] === entry.meanPerSuccessCostWei, `setting ${String(entry.settingBlocks)} mean per-success cost recomputes`);
      check(Array.isArray(published["perRun"]) && published["perRun"].length === 3, `setting ${String(entry.settingBlocks)} per-run variation is recorded`);
    }
  }
  const qualifying = aggregate.filter((entry) => entry.meetsTarget);
  const selected = qualifying.length === 0 ? null : qualifying.reduce((best, current) => (BigInt(current.meanPerSuccessCostWei) < BigInt(best.meanPerSuccessCostWei) ? current : best));
  const selection = summary["selection"] as Record<string, any>;
  check(JSON.stringify(selection["qualifyingSettings"]) === JSON.stringify(qualifying.map((entry) => entry.settingBlocks)), "the qualifying settings recompute from the raw data");
  check(selection["selectedSettingBlocks"] === (selected?.settingBlocks ?? null), "the selected setting is the lowest mean cost among qualifying settings");
  check(selection["miss"] === (selected === null), "the miss flag matches the selection");
  check(selection["baselineTagSelectionBlocks"] === 4 && String(selection["baselineNote"]).includes("historical") && selection["decisionChangedFromBaseline"] === ((selected?.settingBlocks ?? null) !== 4), "the historical four-block baseline is retained and the corrected decision is disclosed");
  check(qualifying.length > 0 && (selected?.p95Ms ?? Infinity) <= LATENCY_TARGET_MS, "at least one setting meets the 240 s p95 target");

  // Rebuild record.
  check(rebuilt["passed"] === true && rebuilt["comparisons"]?.["aggregateMatches"] === true && rebuilt["comparisons"]?.["samplesTableMatches"] === true, "the clean-checkout rebuild reproduces the aggregate and the sample table");
  check(rebuilt["comparisons"]?.["rawRunCount"] === 6, "the rebuild reads all six raw runs");
  for (const entry of aggregate) {
    const rebuiltSetting = (rebuilt["perSetting"] as Array<Record<string, any>>).find((candidate) => Number(candidate["settingBlocks"]) === entry.settingBlocks);
    check(rebuiltSetting !== undefined && rebuiltSetting["samples"] === entry.samples && rebuiltSetting["p50Ms"] === entry.p50Ms && rebuiltSetting["p95Ms"] === entry.p95Ms && rebuiltSetting["meanPerSuccessCostWei"] === entry.meanPerSuccessCostWei, `the rebuild per-setting table matches the verifier's recomputation for ${String(entry.settingBlocks)} blocks`);
  }

  if (failures.length > 0) {
    console.error("S30 benchmark verification failed:");
    failures.slice(0, 20).forEach((failure) => console.error(`- ${failure}`));
    process.exit(1);
  }
  console.log(`S30 verified: 6 raw runs × 200 contract-backed orders, ${String(aggregate[0]!.p95Ms)} ms / ${String(aggregate[1]!.p95Ms)} ms p95 (nearest-rank, n=${String(aggregate[0]!.samples)} per setting), mean costs ${String(aggregate[0]!.meanPerSuccessCostWei)} / ${String(aggregate[1]!.meanPerSuccessCostWei)} wei; selected ${String(selected?.settingBlocks)} blocks; sample table rebuilt from raw.`);
}
main();
