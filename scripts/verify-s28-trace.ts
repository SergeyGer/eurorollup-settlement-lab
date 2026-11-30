/**
 * Offline verification of the TRACE-01 order trace pack.
 *
 * Checks the complete join from the SDK order to the business settlement event, the
 * canonical L2 block, the batcher blob, the beacon sidecar and L1 finality, the independent
 * deriving-verifier match, the exact-canonical-hash balance reads, the manifest digests and
 * the API/SDK extension record. Offline: no lane, RPC or network access is needed.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (path: string): Record<string, any> => JSON.parse(readFileSync(join(repoRoot, path), "utf8")) as Record<string, any>;
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const json = (value: unknown): string => JSON.stringify(value);
const failures: string[] = [];
function check(condition: boolean, message: string): void { if (!condition) failures.push(message); }
function nonEmpty(value: unknown): boolean { return typeof value === "string" && value.length > 0; }

function main(): void {
  const pack = readJson("evidence/s28/trace-pack.json");
  const run = readJson("evidence/s28/trace-run.json");
  check(pack["schemaVersion"] === "1.0.0", "the trace pack schema version is recorded");
  check(pack["reportId"] === "TRACE-01-sponsored-order" && pack["packId"] === "S28", "the trace pack identity is recorded");
  check(/^[0-9a-f]{40}$/.test(String(pack["commit"])), "the capture commit is recorded");
  check(pack["complete"] === true && pack["passed"] === true, "the trace pack is complete and the capture passed");
  check(pack["runId"] === run["sdkOrder"]?.["orderId"], "the pack run id is the SDK order id");

  // 1. SDK order → onchain representation.
  const order = pack["order"] as Record<string, any>;
  check(order["sdkOrderId"] === pack["runId"], "the SDK order id is the pack run id");
  check(nonEmpty(order["idempotencyKeyRecorded"]?.toString?.()) || order["idempotencyKeyRecorded"] === true, "the idempotency-key submission is recorded");
  check(order["quote"]?.["accountId"] === "investor-ada" && order["quote"]?.["assetId"] === "tWETH", "the traced order is the G01 dEUR → tWETH buy");
  check(String(order["quote"]?.["amountBase"]) === "200000000", "the order cash amount is €200");
  check(order["onchainOrderIdMapping"]?.["rule"] === "keccak256('s28-trace:' + sdkOrderId)", "the SDK-to-onchain order id join rule is recorded");
  const mapping = order["onchainOrderIdMapping"] as Record<string, any>;
  check(nonEmpty(mapping["onchainOrderId"]), "the onchain order id is recorded");

  // 2. EntryPoint operation → business settlement event.
  const execution = pack["execution"] as Record<string, any>;
  check(nonEmpty(execution["outerTxHash"]) && /^0x[0-9a-f]{64}$/i.test(String(execution["outerTxHash"])), "the sponsored outer transaction hash is recorded");
  check(/^0x[0-9a-f]{64}$/i.test(String(execution["operationHash"])), "the EntryPoint userOp hash is recorded");
  check(execution["userOperationEvent"]?.["success"] === true, "the user operation event succeeded");
  check(execution["userOperationEvent"]?.["userOpHash"] === execution["operationHash"], "the user operation event carries the recorded userOp hash");
  const business = execution["businessEvent"] as Record<string, any>;
  check(business["name"] === "OrderSettled" && business["eventSignature"] === "OrderSettled(bytes32,address,bytes32,uint256,uint256)", "the business settlement event is OrderSettled");
  check(String(business["orderId"]).toLowerCase() === String(mapping["onchainOrderId"]).toLowerCase(), "the business event order id matches the SDK/onchain join");
  check(String(business["cashAmount"]) === "200000000" && String(business["assetAmount"]) === "100000000000000000", "the business event carries the €200 / 0.1 tWETH quantities");
  check(Number(business["blockGlobalLogIndex"]) >= 0, "the block-global event log index is recorded");
  check(nonEmpty(execution["entryPoint"]) && nonEmpty(execution["account"]) && nonEmpty(execution["paymaster"]) && nonEmpty(execution["orderEntry"]) && nonEmpty(execution["settlement"]), "the EntryPoint, account, paymaster, order-entry and settlement addresses are recorded");
  check(Array.isArray(execution["deploymentRecords"]) && execution["deploymentRecords"].length >= 9, "the sponsored-order deployment records are recorded");

  // 3. Canonical L2 block.
  const l2 = pack["l2Block"] as Record<string, any>;
  check(Number(execution["outerBlockNumber"] ?? run["sponsoredFill"]?.["outerBlockNumber"]) === Number(l2["number"]), "the execution block is the canonical L2 block");
  check(String(l2["hash"]).toLowerCase() === String(run["sponsoredFill"]?.["outerBlockHash"]).toLowerCase(), "the canonical L2 block hash matches the run record");
  check(nonEmpty(l2["hash"]) && /^0x[0-9a-f]{64}$/i.test(String(l2["hash"])), "the L2 block hash is a 32-byte hash");

  // 4. L1 blob + beacon + finality.
  const rollup = pack["rollup"] as Record<string, any>;
  const blob = rollup["selectedBlob"] as Record<string, any>;
  const beacon = rollup["beacon"] as Record<string, any>;
  check(Array.isArray(rollup["blobTransactions"]) && rollup["blobTransactions"].length >= 1, "the batcher blob transaction candidates are recorded");
  check(blob["type"] === 3 && blob["status"] === 1, "the selected L1 transaction is a successful type-3 blob transaction");
  check(Array.isArray(blob["versionedHashes"]) && blob["versionedHashes"].length >= 1, "the blob versioned hash is recorded");
  check(nonEmpty(rollup["batchInbox"]) && /^0x[0-9a-f]{40}$/i.test(String(rollup["batchInbox"])), "the batch inbox address is recorded");
  check(beacon["available"] === true && Number(beacon["slot"]) >= 0, "the beacon slot is recorded");
  check(beacon["executionBlockHashMatches"] === true, "the beacon block's execution payload hash matches the L1 blob block");
  const commitment = String(beacon["commitment"] ?? "").replace(/^0x/, "");
  const expectedVersioned = /^[0-9a-f]{96}$/i.test(commitment) ? `0x01${sha256(Buffer.from(commitment, "hex")).slice(2)}` : "";
  check(beacon["versionedHash"] === expectedVersioned, "the versioned hash is derived from the recorded KZG commitment");
  check((blob["versionedHashes"] as string[]).some((hash) => hash.toLowerCase() === String(beacon["versionedHash"]).toLowerCase()), "the beacon sidecar's blob is the selected batch transaction blob");
  check(nonEmpty(beacon["kzgProof"]), "the KZG proof is recorded");
  check(rollup["l1FinalityCoversBlob"] === true && Number(rollup["l1Finalized"]?.["number"]) >= Number(blob["blockNumber"]), "L1 finality covers the blob transaction block");
  check(rollup["beaconFinality"]?.["available"] === true, "beacon finality is recorded");

  // 5. Independent deriving verifier + exact-canonical-hash balances.
  const verification = pack["verification"] as Record<string, any>;
  const deriving = verification["derivingVerifier"] as Record<string, any>;
  check(deriving["started"] === true && deriving["passed"] === true, "the independent deriving verifier started and passed");
  check(String(deriving["verifierBlockHash"]).toLowerCase() === String(l2["hash"]).toLowerCase(), "the independent derived block hash equals the canonical L2 block hash");
  check(String(deriving["sequencerBlockHash"]).toLowerCase() === String(l2["hash"]).toLowerCase(), "the sequencer block hash equals the canonical L2 block hash");
  const balances = verification["balancesAtBlockHash"] as Record<string, any>;
  check(balances["blockHash"] === l2["hash"], "the balance read is pinned to the canonical L2 block hash");
  check(String(balances["readMethod"]).includes("EIP-1898"), "the exact-hash balance read method is recorded");
  check(balances["allMatch"] === true, "the balances at the canonical block hash match the journal");
  const balanceChecks = balances["checks"] as Array<Record<string, any>>;
  check(balanceChecks.length >= 6 && balanceChecks.every((entry) => entry["match"] === true), "every account/asset balance check passes");
  check(balances["balances"]?.["investor"]?.["dEUR"] === "799950000", "the investor ends with 799.95 dEUR");
  check(balances["balances"]?.["investor"]?.["tWETH"] === "100000000000000000", "the investor receives 0.1 tWETH");
  check(balances["balances"]?.["dealer"]?.["tWETH"] === "900000000000000000", "the dealer keeps 0.9 tWETH");
  check(balances["balances"]?.["fee"]?.["dEUR"] === "50000", "the fee recipient receives the €0.05 fee");

  // 6. Manifest + provenance + API/SDK extension.
  const manifest = pack["manifest"] as Record<string, any>;
  check(typeof manifest["version"] === "string" && manifest["version"].length > 0, "the manifest version is recorded");
  check(Object.values(manifest["sections"] as Record<string, unknown>).every((value) => /^[0-9a-f]{64}$/.test(String(value))), "every manifest section digest is recorded");
  check(sha256(json(manifest["sections"])) === manifest["packDigest"], "the manifest pack digest covers the section digests");
  check(manifest["packDigest"] === run["packDigest"], "the run record carries the committed pack digest");
  check(Object.values(manifest["abiDigests"] as Record<string, unknown>).every((value) => /^[0-9a-f]{64}$/.test(String(value))), "the contract ABI digests are recorded");
  check(Object.keys(manifest["configDigests"] as Record<string, unknown>).length >= 3, "the lane config digests are recorded");
  check(Array.isArray(pack["provenance"]) && pack["provenance"].length >= 4, "provenance sources are recorded for every stage");
  check(Array.isArray(pack["limitations"]) && pack["limitations"].length >= 1, "the pack records its limitations");
  check(pack["config"]?.["images"]?.["opNode"] !== undefined && pack["config"]?.["images"]?.["opReth"] !== undefined, "the lane client image pins are recorded");
  check(run["apiExtension"]?.["checked"] === true && run["apiExtension"]?.["traceIncluded"] === true && run["apiExtension"]?.["status"] === 200, "the API evidence extension returned the trace for the run");

  // 7. Read-only public recording and browser evidence.
  const view = readJson("evidence/s28/trace-view.json");
  check(view["passed"] === true, "the public trace-view browser evidence passed");
  check(view["runId"] === pack["runId"], "the public recording shows the traced run");
  check(view["packDigest"] === manifest["packDigest"], "the public recording shows the committed manifest digest");
  check(Array.isArray(view["checks"]) && view["checks"].length === 11 && (view["checks"] as Array<Record<string, any>>).every((entry) => entry["passed"] === true), "every trace-view browser check passed");
  check((view["checks"] as Array<Record<string, any>>).some((entry) => entry["id"] === "download" && entry["passed"] === true), "the JSON download from the public view was exercised");
  for (const screenshot of view["screenshots"] as Array<Record<string, any>>) {
    const bytes = readFileSync(join(repoRoot, String(screenshot["file"])));
    check(sha256(bytes) === screenshot["sha256"], `the trace-view screenshot ${String(screenshot["file"])} digest matches`);
  }
  const downloaded = readFileSync(join(repoRoot, String(view["download"]["file"])));
  check(sha256(downloaded) === view["download"]["sha256"], "the downloaded trace JSON digest matches");
  check(JSON.parse(downloaded.toString("utf8"))["runId"] === pack["runId"], "the downloaded trace JSON is the committed recording");

  if (failures.length > 0) {
    console.error("TRACE-01 trace-pack verification failed:");
    failures.forEach((failure) => console.error(`- ${failure}`));
    process.exit(1);
  }
  console.log(`TRACE-01 verified: SDK order ${String(pack["runId"])} → userOp ${String(execution["operationHash"]).slice(0, 12)}… → OrderSettled → L2 block ${String(l2["number"])} → blob ${String(blob["txHash"]).slice(0, 12)}… → beacon slot ${String(beacon["slot"])} → L1 finalized ${String(rollup["l1Finalized"]?.["number"])}; independent deriving verifier and exact-hash balances match; manifest ${String(manifest["packDigest"]).slice(0, 12)}…; API/SDK extension recorded.`);
}

main();
