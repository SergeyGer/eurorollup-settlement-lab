/**
 * Offline verification of the S29 platform-acceptance record (T1–T6, recovery and costs).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (path: string): Record<string, any> => JSON.parse(readFileSync(join(repoRoot, path), "utf8")) as Record<string, any>;
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const failures: string[] = [];
function check(condition: boolean, message: string): void { if (!condition) failures.push(message); }
function nonEmpty(value: unknown): boolean { return typeof value === "string" && value.length > 0; }

function main(): void {
  const report = readJson("evidence/s29/acceptance.json");
  const pack = readJson("evidence/s28/trace-pack.json");
  const packBytes = readFileSync(join(repoRoot, "evidence/s28/trace-pack.json"));
  check(report["schemaVersion"] === "1.0.0" && report["reportId"] === "S29-PLATFORM-ACCEPTANCE", "the acceptance report identity is recorded");
  check(/^[0-9a-f]{40}$/.test(String(report["commit"])), "the captured commit is recorded");
  check(report["tracePack"]?.["sha256"] === sha256(packBytes), "the report pins the committed trace-pack digest");
  check(report["tracePack"]?.["manifestDigest"] === pack["manifest"]?.["packDigest"], "the report pins the trace-pack manifest digest");
  check(report["tracePack"]?.["runId"] === pack["runId"], "the report pins the traced run id");
  check(report["summary"]?.["total"] === 7 && report["summary"]?.["passedCount"] === 7, "all seven acceptance groups are recorded as passing");
  check(report["passed"] === true && report["firstFailure"] === null, "the acceptance record is complete with no first failure");

  const tests = report["tests"] as Record<string, Record<string, any>>;
  // T1
  const t1 = tests["T1"]!;
  check(t1["passed"] === true, "T1 golden order passed");
  check(t1["quantities"]?.["fillCashBase"] === "200000000" && t1["quantities"]?.["unitsReceivedBase"] === "100000000000000000", "T1 records the €200 / 0.100000 tWETH quantities");
  check(t1["quantities"]?.["spendableAfterBase"] === "799950000" && t1["quantities"]?.["feeBase"] === "50000", "T1 records 799.95 spendable and the €0.05 business fee");
  check(t1["sponsorNativeCharge"]?.["chargedToSponsorWei"] === t1["sponsorNativeCharge"]?.["actualGasCostWei"] && BigInt(String(t1["sponsorNativeCharge"]?.["actualGasCostWei"])) > 0n, "T1 records the sponsor native charge separately");
  check(t1["beneficiaryPayment"]?.["beneficiaryPaymentWei"] === t1["sponsorNativeCharge"]?.["actualGasCostWei"], "T1 records the beneficiary payment separately and equal to the observed charge");
  check(t1["journalAndContractBaseUnits"]?.["allMatch"] === true && t1["journalAndContractBaseUnits"]?.["checks"]?.length >= 6, "T1 compares journal and contract base units at the canonical block");
  // T2
  const t2 = tests["T2"]!;
  check(t2["passed"] === true, "T2 one continuous trace passed");
  const online = t2["online"] as Record<string, any>;
  for (const key of ["l2BlockByHash", "outerTransactionByHash", "outerReceiptBlockHash", "userOperationLog", "businessLogGlobalIndex", "businessLogEmitter", "businessLogTopics", "blobTransaction", "blobVersionedHash", "beaconSidecarCommitment", "l1FinalityCoversBlob"]) check(online[key] === true, `T2 online validation ${key} passed`);
  check(online["unrelatedBlob"]?.["available"] === true && online["unrelatedBlob"]?.["failsBeaconCommitmentMatch"] === true, "T2 shows an unrelated blob in the same window fails the membership relation");
  check(nonEmpty(t2["membershipProcedure"]), "T2 records the reproducible derivation procedure");
  // T3
  const t3 = tests["T3"]!;
  check(t3["passed"] === true, "T3 duplicate and restart passed");
  check(t3["checks"]?.["orderFilledOnce"] === true && t3["checks"]?.["oneEconomicEffect"] === true && t3["checks"]?.["duplicateEventDeliveryStable"] === true && t3["checks"]?.["outboxDrained"] === true, "T3 records one economic effect, a stable duplicate delivery and drained outbox");
  check(t3["afterRestart"]?.["portfolio"]?.["balances"]?.["dEUR"]?.["availableBase"] === "799950000", "T3 recovers the original balances after restart");
  // T4
  const t4 = tests["T4"]!;
  check(t4["passed"] === true, "T4 canonical anchors passed");
  check(t4["logIndex"]?.["resolvedOnline"] === true && Number(t4["logIndex"]?.["value"]) >= 0, "T4 resolves the block-global log index emitter/topics online");
  check(String(t4["exactHashBalances"]?.["readMethod"]).includes("EIP-1898"), "T4 records exact-canonical-hash balance reads");
  check(t4["orphanRefusal"]?.["rejected"] === true, "T4 refuses an orphaned observation");
  check(nonEmpty(t4["supersededEvidenceRetained"]?.["s20ReorgDrill"]), "T4 retains the separate S20 reorg evidence");
  // T5
  const t5 = tests["T5"]!;
  const cases = t5["cases"] as Array<Record<string, any>>;
  check(t5["passed"] === true && cases.length === 5 && cases.every((entry) => entry["rejected"] === true && entry["exitCode"] === 1 && nonEmpty(entry["firstFailingField"])), "T5 records all five meaningful negative cases rejected with a first failing field and non-zero exit");
  check(cases.some((entry) => entry["id"] === "checksum-fee-plus-one-base-unit" && entry["firstFailingField"] === "pack.sha256"), "T5 checksum tampering is rejected at the pack checksum");
  check(cases.some((entry) => entry["id"] === "semantic-fee-plus-one-base-unit" && String(entry["semanticFirstFailure"]).includes("fee")), "T5 a recomputed-manifest fee mutation is caught at the fee balance");
  check(cases.some((entry) => entry["id"] === "operation-hash-replaced") && cases.some((entry) => entry["id"] === "blob-reference-swapped") && cases.some((entry) => entry["id"] === "orphaned-block-substituted"), "T5 covers operation hash, blob reference and orphaned block mutations");
  for (const entry of cases) {
    const copyPath = join(repoRoot, "evidence/s29/negative-tests", `${String(entry["id"])}.json`);
    const copyBytes = readFileSync(copyPath);
    check(sha256(copyBytes) === entry["copyDigest"], `T5 retains the raw tampered copy for ${String(entry["id"])}`);
    const result = readJson(`evidence/s29/negative-tests/${String(entry["id"])}.result.json`);
    check(result["rejected"] === true && result["firstFailingField"] === entry["firstFailingField"], `T5 result record matches for ${String(entry["id"])}`);
  }
  // T6
  const t6 = tests["T6"]!;
  const archive = t6["archive"] as Record<string, any>;
  check(t6["passed"] === true, "T6 operating evidence passed");
  check(archive["pack"]?.["sha256"] === sha256(packBytes) && archive["pack"]?.["manifestDigest"] === pack["manifest"]?.["packDigest"], "T6 archives the accepted trace pack");
  check(nonEmpty(archive["toolVersions"]?.["node"]) && nonEmpty(archive["toolVersions"]?.["pnpm"]) && /^[0-9a-f]{40}$/.test(String(archive["toolVersions"]?.["gitCommit"])), "T6 archives tool versions and the published commit");
  check(archive["readOnlyReplayPath"]?.includes("?view=trace"), "T6 records the read-only replay path");
  check(Object.keys(archive["chainConfiguration"]?.["configDigests"] ?? {}).length >= 3, "T6 archives the chain configuration digests");
  check(archive["offlineVerifierOutput"]?.["exitCode"] === 0 && String(archive["offlineVerifierOutput"]?.["stdout"]).includes("TRACE-01 verified"), "T6 archives a passing offline verifier output");
  check(archive["onlineVerifierOutput"]?.["onlineChecks"] !== undefined, "T6 archives the online verifier output");
  check(archive["freshExecution"]?.["outerTxHash"] === pack["execution"]?.["outerTxHash"], "T6 records the fresh execution separately");
  check(archive["offlineReplay"]?.["verifier"] === "pnpm s28:verify", "T6 records the offline replay separately");
  check(archive["acceleratedOrImported"]?.["accelerated"] === false && archive["acceleratedOrImported"]?.["imported"] === false, "T6 records that no accelerated or imported results were used");

  // Recovery and costs.
  check(report["recovery"]?.["passed"] === true && report["recovery"]?.["checks"]?.["projectionsRebuiltFromEventLog"] === true, "recovery rebuilds projections from the canonical event log");
  check(report["recovery"]?.["controlledReorgDrill"]?.["separate"] === true && nonEmpty(report["recovery"]?.["controlledReorgDrill"]?.["file"]), "recovery keeps the controlled S20 reorg drill separate");
  const costs = report["costs"] as Record<string, any>;
  check(BigInt(String(costs["sponsorPayment"]?.["paymasterDepositDeltaWei"])) < 0n, "costs record the negative sponsor payment delta");
  check(costs["beneficiaryDelta"]?.["beneficiaryPaymentWei"] === costs["opFeeComponents"]?.["userOperationActualGasCostWei"], "costs separate sponsor payment and beneficiary delta");
  check(costs["opFeeComponents"]?.["l1DataFeeWei"] === null && Array.isArray(costs["explicitUnavailable"]) && costs["explicitUnavailable"].length >= 1, "costs represent unavailable L1 data fee explicitly");
  check(costs["opFeeComponents"]?.["l2ExecutionFeeWei"] !== undefined && costs["checksDependingOnUnavailable"]?.length >= 1, "costs report the observed OP fee component and dependent checks");

  if (failures.length > 0) {
    console.error("S29 acceptance verification failed:");
    failures.forEach((failure) => console.error(`- ${failure}`));
    process.exit(1);
  }
  console.log(`S29 verified: T1–T6 + recovery 7/7, 5 negative cases rejected with first fields, sponsor/beneficiary costs separated, offline+online archives recorded; trace pack ${String(pack["manifest"]?.["packDigest"]).slice(0, 12)}….`);
}

main();
