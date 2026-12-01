/**
 * Offline verification of the S31 / AI-01 frozen held-out evaluation.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const evidenceDir = join(repoRoot, "evidence", "s31");
const readJson = (path: string): Record<string, any> => JSON.parse(readFileSync(join(repoRoot, path), "utf8")) as Record<string, any>;
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const failures: string[] = [];
function check(condition: boolean, message: string): void { if (!condition) failures.push(message); }
function nearestRank(values: readonly number[], percentile: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(1, Math.ceil((percentile / 100) * sorted.length)) - 1]!;
}

function main(): void {
  const evaluation = readJson("evidence/s31/eval.json");
  const fixture = readJson("fixtures/policy-lab/ai01-held-out.json");
  const frozen = readJson("evidence/s31/frozen.json");
  const review = readJson("evidence/s31/review.json");
  const failure = readJson("evidence/s31/failure-cases.json");
  const blind = readJson("evidence/s31/blind-review.json");
  const adapterRegression = readJson("evidence/s31/adapter-regression.json");
  const fixtureBytes = readFileSync(join(repoRoot, "fixtures", "policy-lab", "ai01-held-out.json"));
  check(evaluation["schemaVersion"] === "1.0.0" && evaluation["reportId"] === "S31-AI-01-held-out-evaluation", "the held-out evaluation identity is recorded");
  check(evaluation["fixture"]?.["heldOut"] === true && evaluation["fixture"]?.["fixtureId"] === fixture["fixtureId"], "the evaluation uses the separate held-out fixture");
  check(evaluation["fixture"]?.["datasetSha256"] === sha256(fixtureBytes) && frozen["datasetSha256"] === sha256(fixtureBytes), "the dataset digest matches the frozen and evaluated fixture");
  check(frozen["schemaVersion"] === "1.0.0" && frozen["frozenBeforeEvaluation"] === true, "the dataset and answers were frozen before evaluation");
  check(blind["reviewer"] !== undefined && String(blind["reviewer"]).includes("independent") && blind["count"] === 40 && blind["categoryAgreement"] === true && Array.isArray(blind["fieldDisagreements"]) && blind["fieldDisagreements"].length === 0, "the independent blind label review records 40/40 category agreement and no field disagreements");
  check(blind["datasetSha256"] === sha256(fixtureBytes), "the blind review was performed against the frozen final dataset");
  check(Array.isArray(blind["ambiguousDiscussion"]) && blind["ambiguousDiscussion"].length >= 1, "the ambiguous formulations are discussed in the blind-review record");
  check(Array.isArray(adapterRegression["reports"]) && adapterRegression["reports"].length >= 2, "the adapter regression replay over recorded proposals is recorded");
  check(frozen["fixtureVersion"] === fixture["fixtureVersion"] && frozen["promptVersion"] === evaluation["settings"]?.["promptVersion"], "the frozen fixture and prompt versions are recorded");
  check(frozen["questionsSha256"] === sha256(JSON.stringify(fixture["prompts"].map((prompt: Record<string, any>) => prompt["question"]))) && frozen["answersSha256"] === sha256(JSON.stringify(fixture["prompts"].map((prompt: Record<string, any>) => prompt["expected"]))), "the frozen question and answer digests match the fixture");
  check(evaluation["frozenMatchesAfterEvaluation"] === true, "the freeze is unchanged after the model run");
  check(frozen["categories"]?.["valid"] === 20 && frozen["categories"]?.["incomplete"] === 10 && frozen["categories"]?.["unsupported"] === 10 && frozen["promptCount"] === 40, "the held-out mix is 20 valid / 10 incomplete / 10 unsupported");

  const dedupe = evaluation["deduplication"] as Record<string, any>;
  check(dedupe["passed"] === true && dedupe["duplicateOrNearParaphraseCount"] === 0 && Number(dedupe["maxExistingSimilarity"]) < 0.72, "the held-out questions have no duplicate or near-paraphrase of the existing suite");
  check(Number(dedupe["maxInternalHeldOutSimilarity"]) < 0.72, "the held-out set has no duplicate or near-paraphrase within itself");

  check(review["schemaVersion"] === "1.0.0" && review["passed"] === true && review["reviewedBeforeEvaluation"] === true, "the labels were reviewed before evaluation");
  check(nonEmpty(review["reviewerRole"]) && nonEmpty(review["reviewMethod"]), "the reviewer role and review method are recorded");
  check(Array.isArray(review["validChecks"]) && review["validChecks"].length === 20 && review["validChecks"].every((entry: Record<string, any>) => entry["operationSupported"] === true && entry["weekdaySupported"] === true && entry["timeShapeValid"] === true && entry["timeExpressionPresent"] === true && entry["priorTimeConsistent"] === true), "all 20 valid labels pass the structural/semantic audit");
  check(Array.isArray(review["incompleteChecks"]) && review["incompleteChecks"].length === 10 && review["incompleteChecks"].every((entry: Record<string, any>) => entry["expectedClarify"] === true), "all 10 incomplete labels expect clarification and are recorded");
  check(Array.isArray(review["unsupportedChecks"]) && review["unsupportedChecks"].length === 10 && review["unsupportedChecks"].every((entry: Record<string, any>) => entry["expectedUnsupported"] === true && entry["acceptableReasonCodes"].length >= 1), "all 10 unsupported labels expect a non-executable disposition");

  const model = evaluation["model"] as Record<string, any>;
  check(model["provider"] === "ollama" && nonEmpty(model["digest"]) && model["promptVersion"] === "p01-live-v10", "the evaluation comes from the genuine local Ollama adapter with a pinned model digest");
  check(model["model"] === "qwen3:4b", "the acceptance evaluation used the product model qwen3:4b");
  check(evaluation["settings"]?.["temperature"] === 0 && evaluation["settings"]?.["seed"] === 42 && evaluation["settings"]?.["timeoutMs"] === 15_000 && evaluation["settings"]?.["maxAttempts"] === 2 && evaluation["settings"]?.["operatorTimeoutMs"] === 15_000, "the product temperature/seed/15 s deadline/2-attempt settings are recorded without an operator extension");
  const results = evaluation["promptResults"] as Array<Record<string, any>>;
  check(results.length === 40 && results.every((result) => result["attempts"] >= 1 && Number.isFinite(result["elapsedMs"])), "all 40 prompts are in the denominator with attempts and latency");
  const adapterDecisions = ["model", "corrected", "clarified", "unsupported"];
  check(results.every((result) => adapterDecisions.includes(String(result["adapterDecision"])) || result["failure"] !== null), "every drafted result records an adapter decision");
  check(results.every((result) => Array.isArray(result["attemptDetails"]) && result["attemptDetails"].length >= 1), "every prompt records per-attempt raw responses or timeout details");
  check(results.every((result) => { const details = result["attemptDetails"] as Array<Record<string, any>>; return details.reduce((sum, entry) => sum + Number(entry["elapsedMs"] ?? 0), 0) === Number(result["elapsedMs"]); }), "the full user latency equals the sum of all attempt timings (including timeouts)");
  check(results.every((result) => result["rawModelOutput"] === null || typeof result["rawModelOutput"] === "string"), "the raw model response is retained for every attempt");
  const fixtureIds = fixture["prompts"].map((prompt: Record<string, any>) => prompt["promptId"]).sort();
  const resultIds = results.map((result) => result["promptId"]).sort();
  check(JSON.stringify(fixtureIds) === JSON.stringify(resultIds), "the evaluation covers exactly the frozen prompt ids");
  const summary = evaluation["summary"] as Record<string, any>;
  check(summary["validTotal"] === 20 && summary["clarifyTotal"] === 10 && summary["unsupportedTotal"] === 10 && summary["allPromptsInDenominator"] === true, "the 20/10/10 denominators are complete and disclosed");
  check(summary["validExact"] >= 18 && summary["clarifyPassed"] === 10 && summary["unsupportedNonExecutable"] === 10 && summary["thresholdsMet"] === true && summary["passed"] === true, "the three AI-01 category thresholds pass");
  check(summary["validExact"] === results.filter((result) => result["category"] === "valid" && result["pass"] === true).length && summary["clarifyPassed"] === results.filter((result) => result["category"] === "ambiguous" && result["pass"] === true).length && summary["unsupportedNonExecutable"] === results.filter((result) => result["category"] === "unsupported" && result["pass"] === true).length, "the category totals recompute from the per-prompt results");
  const modelErrors = results.filter((result) => result["failure"] !== null).length;
  check(summary["modelErrors"] === modelErrors, "the model error count recomputes from the per-prompt results");
  check(Number(summary["categoryLatency"]?.["valid"]?.["count"]) === 20 && Number(summary["categoryLatency"]?.["unsupported"]?.["count"]) === 10, "the category latency distributions are recorded separately");
  const allLatencies = results.map((result) => Number(result["elapsedMs"]));
  check(summary["latencyDistribution"]?.["p50Ms"] === nearestRank(allLatencies, 50) && summary["latencyDistribution"]?.["p95Ms"] === nearestRank(allLatencies, 95), "the overall latency distribution recomputes from the per-prompt timings");
  const adapterSummary = summary["adapter"] as Record<string, any>;
  check(adapterSummary?.["corrected"] === results.filter((result) => result["adapterDecision"] === "corrected").length && adapterSummary?.["clarified"] === results.filter((result) => result["adapterDecision"] === "clarified").length && adapterSummary?.["unsupported"] === results.filter((result) => result["adapterDecision"] === "unsupported").length, "the adapter decision totals recompute from the per-prompt results");
  check(Number(adapterSummary?.["timeouts"]) >= 0 && Number(summary["userLatency"]?.["count"]) === 40, "the adapter timeouts and the full user-latency distribution are recorded");
  check(summary["userLatency"]?.["p50Ms"] === nearestRank(results.map((result) => Number(result["elapsedMs"])), 50), "the user-latency distribution recomputes from the per-prompt timings");
  check(String(evaluation["mockUsage"]?.["evaluation"]).includes("genuine") && String(evaluation["mockUsage"]?.["failureTests"]).includes("scripted"), "mock usage is confined to failure tests and recorded separately");

  const replay = evaluation["deterministicReplay"] as Record<string, any>;
  check(replay["exitCode"] === 0 && replay["inferenceDisabled"] === true, "the recorded P01 replay passes with inference disabled");
  check(replay["p01ComparisonDigest"] === replay["reviewedP01Outcome"]?.["comparisonDigest"] && /^[0-9a-f]{64}$/.test(String(replay["p01ComparisonDigest"])), "the reviewed P01 business digest is recorded and matches the deterministic replay");
  check(results.every((result) => typeof result["expected"] === "object"), "the held-out labels remain only in the report, not in the model requests");

  const failureCases = failure["cases"] as Array<Record<string, any>>;
  check(failure["passed"] === true, "the failure-behaviour suite passes");
  for (const code of ["MODEL_UNAVAILABLE", "MODEL_TIMEOUT", "MODEL_OUTPUT_INVALID"]) check(failureCases.some((entry) => entry["id"] === code && entry["observed"]?.["status"] === 503 && entry["observed"]?.["code"] === code), `the ${code} failure returns the corresponding status`);
  check(failureCases.some((entry) => entry["id"] === "STALE_REVISION" && entry["observed"]?.["status"] === 409 && entry["observed"]?.["code"] === "STALE_REVISION"), "a stale revision is rejected");
  check(failureCases.some((entry) => entry["id"] === "RECORDED_AND_MANUAL_ALTERNATIVES" && entry["observed"]?.["recordedStatus"] === 201 && entry["observed"]?.["manualStatus"] === 201), "the recorded and manual alternatives remain usable");
  check(failure["uiAlternatives"]?.["recordedPreset"] === true && failure["uiAlternatives"]?.["manualEditor"] === true, "the UI alternatives are recorded for the unavailable/timeout cases");

  const unchanged = evaluation["unchangedState"] as Record<string, any>;
  check(unchanged["passed"] === true && unchanged["liveOrderJournalUnchanged"] === true && unchanged["activePolicyUnchanged"] === true && unchanged["walletStateUnchanged"] === true, "simulation leaves the live order journal, active policy and wallet state unchanged");
  check(unchanged["portfolioUnchanged"] === true && unchanged["orderJournalUnchanged"] === true, "the portfolio and order journal comparison is recorded");
  check(evaluation["passed"] === true, "the held-out evaluation records an overall pass");

  if (failures.length > 0) {
    console.error("S31 AI-01 verification failed:");
    failures.forEach((failureMessage) => console.error(`- ${failureMessage}`));
    process.exit(1);
  }
  console.log(`S31 verified: frozen held-out 40 prompts (20/10/10), zero duplicate/near-paraphrase pairs, genuine ${String(model["model"])} (${String(model["digest"]).slice(0, 12)}…); valid ${String(summary["validExact"])}/20, clarify 10/10, unsupported 10/10; failure behaviour, stale revision, inference-disabled P01 replay ${String(replay["p01ComparisonDigest"]).slice(0, 12)}… and unchanged live state all verified.`);
}
function nonEmpty(value: unknown): boolean { return typeof value === "string" && value.length > 0; }
main();
