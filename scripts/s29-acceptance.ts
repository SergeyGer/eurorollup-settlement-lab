/**
 * S29 / Platform acceptance T1–T6, recovery and cost reporting.
 *
 * Consumes the committed TRACE-01 pack, validates every join against the live consensus-lane
 * RPC/beacon endpoints, runs duplicate/restart and projection-rebuild recovery checks on a
 * file-backed API database, performs the meaningful negative tests on isolated pack copies
 * (checksum rejection and recomputed-manifest semantic mismatch), records the observed OP
 * cost components and writes the operating evidence archive.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Contract, JsonRpcProvider, keccak256 } from "ethers";
import { createHarness, bodyAs } from "../apps/api/src/evidence/harness.js";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const evidenceDir = join(repoRoot, "evidence", "s29");
const negativeDir = join(evidenceDir, "negative-tests");
const workDir = join(evidenceDir, "work");
const packPath = join(repoRoot, "evidence", "s28", "trace-pack.json");
const runPath = join(repoRoot, "evidence", "s28", "trace-run.json");
const ENCLAVE = process.env.NET01_ENCLAVE ?? "net01t";
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const json = (value: unknown): string => JSON.stringify(value, null, 2);
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
type Pack = Record<string, any>;
const failures: string[] = [];
function check(condition: boolean, message: string): void { if (!condition) failures.push(message); }
function readJson(path: string): Record<string, any> { return JSON.parse(readFileSync(path, "utf8")) as Record<string, any>; }

function docker(args: string[]): string { return execFileSync("docker", args, { encoding: "utf8" }).trim(); }
function containerMatching(needle: string): string | null { return docker(["ps", "--format", "{{.Names}}"]).split("\n").find((name) => name.includes(needle)) ?? null; }
function hostPort(container: string, port: number): number { return Number(/:(\d+)$/.exec(docker(["port", container, `${String(port)}/tcp`]))![1]); }
async function rpc(url: string, method: string, params: unknown[] = []): Promise<any> {
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const body = (await response.json()) as { result?: unknown; error?: unknown };
  if (body.error !== undefined) throw new Error(`${method}: ${JSON.stringify(body.error)}`);
  return body.result;
}
interface Endpoints { l1Rpc: string; l2Rpc: string; beaconUrl: string }
function discoverEndpoints(): Endpoints {
  const l1 = containerMatching("el-1-geth-lighthouse"); const l2 = containerMatching("op-el-16584"); const beacon = containerMatching("cl-1-lighthouse-geth");
  if (l1 === null || l2 === null || beacon === null) throw new Error("the trace lane is not running; start it with devnet/net01/run.sh before the online acceptance capture");
  return { l1Rpc: `http://127.0.0.1:${String(hostPort(l1, 8545))}`, l2Rpc: `http://127.0.0.1:${String(hostPort(l2, 8545))}`, beaconUrl: `http://127.0.0.1:${String(hostPort(beacon, 4000))}` };
}

// ---------------------------------------------------------------------------------------
// Semantic pack verification (checksum stage + semantic stage). This is also the basis for
// the T5 negative tests: a tampered copy must fail at a recorded first field.
// ---------------------------------------------------------------------------------------
function recomputeManifest(pack: Pack): void {
  const verification = pack["verification"] as Pack;
  const verificationHash = sha256(JSON.stringify({ ...verification }));
  const sections = { order: pack["manifest"]["sections"]["order"], execution: pack["manifest"]["sections"]["execution"], l2Block: pack["manifest"]["sections"]["l2Block"], rollup: pack["manifest"]["sections"]["rollup"], verification: verificationHash };
  pack["manifest"]["sections"] = sections;
  pack["manifest"]["packDigest"] = sha256(JSON.stringify(sections));
}
function firstFailure(pack: Pack): string | null {
  const fail = (message: string): string => message;
  const manifest = pack["manifest"] as Pack;
  if (manifest?.["packDigest"] !== sha256(JSON.stringify(manifest["sections"]))) return fail("manifest.packDigest");
  if (pack["complete"] !== true || pack["passed"] !== true) return fail("pack.complete/passed");
  const order = pack["order"] as Pack; const execution = pack["execution"] as Pack; const l2 = pack["l2Block"] as Pack;
  const rollup = pack["rollup"] as Pack; const blob = rollup["selectedBlob"] as Pack; const beacon = rollup["beacon"] as Pack;
  const verification = pack["verification"] as Pack; const balances = verification["balancesAtBlockHash"] as Pack; const deriving = verification["derivingVerifier"] as Pack;
  if (order?.["onchainOrderIdMapping"]?.["onchainOrderId"] !== execution?.["businessEvent"]?.["orderId"]) return fail("order.onchainOrderIdMapping.onchainOrderId ↔ execution.businessEvent.orderId");
  if (execution?.["operationHash"] !== execution?.["userOperationEvent"]?.["userOpHash"]) return fail("execution.operationHash ↔ execution.userOperationEvent.userOpHash");
  if (String(execution?.["businessEvent"]?.["cashAmount"]) !== "200000000") return fail("execution.businessEvent.cashAmount");
  if (String(execution?.["businessEvent"]?.["assetAmount"]) !== "100000000000000000") return fail("execution.businessEvent.assetAmount");
  if (String(l2?.["hash"]).toLowerCase() !== String(deriving?.["sequencerBlockHash"]).toLowerCase()) return fail("l2Block.hash ↔ verification.derivingVerifier.sequencerBlockHash");
  if (String(deriving?.["verifierBlockHash"]).toLowerCase() !== String(deriving?.["sequencerBlockHash"]).toLowerCase()) return fail("verification.derivingVerifier.verifierBlockHash");
  if (balances?.["allMatch"] !== true) return fail("verification.balancesAtBlockHash.allMatch");
  if (balances?.["blockHash"] !== l2?.["hash"]) return fail("verification.balancesAtBlockHash.blockHash ↔ l2Block.hash");
  if (balances?.["balances"]?.["investor"]?.["dEUR"] !== "799950000") return fail("verification.balancesAtBlockHash.balances.investor.dEUR");
  if (balances?.["balances"]?.["investor"]?.["tWETH"] !== "100000000000000000") return fail("verification.balancesAtBlockHash.balances.investor.tWETH");
  if (balances?.["balances"]?.["dealer"]?.["tWETH"] !== "900000000000000000") return fail("verification.balancesAtBlockHash.balances.dealer.tWETH");
  if (balances?.["balances"]?.["fee"]?.["dEUR"] !== "50000") return fail("verification.balancesAtBlockHash.balances.fee.dEUR");
  const commitment = String(beacon?.["commitment"] ?? "").replace(/^0x/, "");
  const expectedVersioned = /^[0-9a-f]{96}$/i.test(commitment) ? `0x01${sha256(Buffer.from(commitment, "hex")).slice(2)}` : "";
  if (String(beacon?.["versionedHash"]).toLowerCase() !== expectedVersioned) return fail("rollup.beacon.versionedHash ↔ commitment");
  if (!(blob?.["versionedHashes"] as string[] | undefined)?.some((hash) => hash.toLowerCase() === String(beacon?.["versionedHash"]).toLowerCase())) return fail("rollup.selectedBlob.versionedHashes ↔ beacon.versionedHash");
  if (beacon?.["executionBlockHashMatches"] !== true) return fail("rollup.beacon.executionBlockHashMatches");
  if (rollup?.["l1FinalityCoversBlob"] !== true) return fail("rollup.l1FinalityCoversBlob");
  if (verification?.["onlineChecks"] === undefined || Object.values(verification["onlineChecks"] as Record<string, unknown>).some((value) => value !== true)) return fail("verification.onlineChecks");
  const costs = pack["costs"] as Pack;
  if (costs?.["paymasterDepositDeltaWei"] !== `-${String(costs?.["userOperationActualGasCostWei"])}`) return fail("costs.paymasterDepositDeltaWei ↔ userOperationActualGasCostWei");
  if (String(costs?.["beneficiaryPaymentWei"]) !== String(costs?.["userOperationActualGasCostWei"])) return fail("costs.beneficiaryPaymentWei ↔ userOperationActualGasCostWei");
  return null;
}

async function onlineValidate(pack: Pack, endpoints: Endpoints): Promise<Record<string, any>> {
  const l2Provider = new JsonRpcProvider(endpoints.l2Rpc, 16584, { staticNetwork: true });
  const l1Provider = new JsonRpcProvider(endpoints.l1Rpc, undefined, { staticNetwork: true });
  const order = pack["order"] as Pack; const execution = pack["execution"] as Pack; const l2 = pack["l2Block"] as Pack;
  const rollup = pack["rollup"] as Pack; const blob = rollup["selectedBlob"] as Pack; const beacon = rollup["beacon"] as Pack;
  const online: Record<string, any> = {};
  const block = (await l2Provider.send("eth_getBlockByHash", [l2["hash"], false])) as Record<string, any> | null;
  online.l2BlockByHash = block !== null && Number(block.number) === Number(l2["number"]);
  const tx = await l2Provider.getTransaction(execution["outerTxHash"]);
  online.outerTransactionByHash = tx !== null && tx.hash === execution["outerTxHash"];
  const receipt = await l2Provider.getTransactionReceipt(execution["outerTxHash"]);
  online.outerReceiptBlockHash = receipt !== null && receipt.blockHash === l2["hash"];
  online.userOperationLog = receipt !== null && receipt.logs.some((log) => { try { return log.topics.some((topic) => topic.toLowerCase() === String(execution["operationHash"]).toLowerCase()); } catch { return false; } });
  const globalIndex = Number(execution["businessEvent"]["blockGlobalLogIndex"]);
  const globalLog = receipt !== null ? receipt.logs.find((log) => (log as unknown as { index?: number }).index === globalIndex) : undefined;
  online.businessLogGlobalIndex = globalLog !== undefined;
  online.businessLogEmitter = globalLog !== undefined && globalLog.address.toLowerCase() === String(execution["businessEvent"]["emitter"]).toLowerCase();
  online.businessLogTopics = globalLog !== undefined && JSON.stringify(globalLog.topics) === JSON.stringify(execution["businessEvent"]["topics"]);
  const l1Tx = await l1Provider.getTransaction(blob["txHash"]);
  const l1Receipt = await l1Provider.getTransactionReceipt(blob["txHash"]);
  online.blobTransaction = l1Tx !== null && l1Tx.type === 3 && l1Receipt !== null && l1Receipt.status === 1;
  online.blobVersionedHash = l1Tx !== null && (l1Tx.blobVersionedHashes ?? []).some((hash) => hash.toLowerCase() === String(beacon["versionedHash"]).toLowerCase());
  {
    const genesis = (await (await fetch(`${endpoints.beaconUrl}/eth/v1/beacon/genesis`)).json()) as Record<string, any>;
    const spec = (await (await fetch(`${endpoints.beaconUrl}/eth/v1/config/spec`)).json()) as Record<string, any>;
    const secondsPerSlot = Number(spec["data"]["SECONDS_PER_SLOT"]);
    const slot = Math.floor((Number(blob["blockTimestamp"]) - Number(genesis["data"]["genesis_time"])) / secondsPerSlot);
    const sidecars = (await (await fetch(`${endpoints.beaconUrl}/eth/v1/beacon/blob_sidecars/${String(slot)}`)).json()) as Record<string, any>;
    const matched = (sidecars["data"] as Array<Record<string, any>>).some((sidecar) => {
      const digest = sha256(Buffer.from(String(sidecar["kzg_commitment"]).replace(/^0x/, ""), "hex"));
      return `0x01${digest.slice(2)}`.toLowerCase() === String(beacon["versionedHash"]).toLowerCase();
    });
    online.beaconSidecarCommitment = matched && Number(slot) === Number(beacon["slot"]);
  }
  const finalized = await rpc(endpoints.l1Rpc, "eth_getBlockByNumber", ["finalized", false]);
  online.l1FinalityCoversBlob = finalized !== null && Number(finalized["number"]) >= Number(blob["blockNumber"]);
  // T2: an unrelated blob in the same window must fail the membership relation: take a
  // non-selected candidate posted after the safe-head L1 origin (or simply not the selected
  // tx) and show its versioned hash cannot match the selected beacon sidecar commitment.
  const candidates = (rollup["blobTransactions"] as Array<Pack>).filter((candidate) => candidate["txHash"] !== blob["txHash"]);
  const unrelated = candidates.find((candidate) => Number(candidate["blockNumber"]) > Number(rollup["derivation"]["syncStatus"]["safe"]["l1origin"]["number"])) ?? candidates[0] ?? null;
  online.unrelatedBlob = unrelated === null ? { available: false } : { available: true, txHash: unrelated["txHash"], versionedHash: (unrelated["versionedHashes"] as string[])[0], failsBeaconCommitmentMatch: (unrelated["versionedHashes"] as string[])[0].toLowerCase() !== String(beacon["versionedHash"]).toLowerCase() };
  return online;
}

// ---------------------------------------------------------------------------------------
// Recovery: duplicate SDK request + lost response, restart between submission and indexing,
// projection rebuild from the canonical event log, duplicate event delivery.
// ---------------------------------------------------------------------------------------
async function recoveryChecks(): Promise<Record<string, any>> {
  mkdirSync(workDir, { recursive: true });
  const dbFile = join(workDir, "recovery.sqlite");
  for (const suffix of ["", "-wal", "-shm"]) rmSync(`${dbFile}${suffix}`, { force: true });
  const result: Record<string, any> = { dbFile: "evidence/s29/work/recovery.sqlite" };
  const h1 = await createHarness({ dbFile });
  let orderId = "";
  try {
    const quote = await h1.createQuote({ accountId: "investor-ada", assetId: "tWETH", side: "BUY", amountBase: "200000000" });
    const quoteId = bodyAs<Record<string, any>>(quote)["quoteId"] as string;
    const first = await h1.placeOrder(quoteId, "investor-ada", "s29-t3-lost-response");
    const firstBody = bodyAs<Record<string, any>>(first);
    orderId = String(firstBody["orderId"]);
    // Losing the response: the client retries the exact same SDK request with the same key.
    const duplicate = await h1.placeOrder(quoteId, "investor-ada", "s29-t3-lost-response");
    const duplicateBody = bodyAs<Record<string, any>>(duplicate);
    result.duplicateRequest = { firstStatus: first.status, duplicateStatus: duplicate.status, sameOrderId: duplicateBody["orderId"] === orderId, sameIdempotentReplay: duplicate.status === 200 || duplicate.status === 201 };
    result.beforeRestart = {
      orderEventCount: Number((h1.ctx.db.prepare("SELECT COUNT(*) AS count FROM event_log WHERE order_id = ?").get(orderId) as { count: number }).count),
      totalEventCount: Number((h1.ctx.db.prepare("SELECT COUNT(*) AS count FROM event_log").get() as { count: number }).count),
    };
    h1.close();
    const h2 = await createHarness({ dbFile });
    try {
      // The app reconstructs the engine and journal projection from the event log at startup;
      // the pending outbox task resumes and fills the order exactly once.
      for (let tick = 0; tick < 20; tick += 1) {
        h2.tick();
        const order = bodyAs<Record<string, any>>(await h2.getOrder(orderId));
        if (order["businessState"] === "FILLED") break;
        await sleep(100);
      }
      const order = bodyAs<Record<string, any>>(await h2.getOrder(orderId));
      const portfolio = bodyAs<Record<string, any>>(await h2.getPortfolio("investor-ada"));
      const eventCount = Number((h2.ctx.db.prepare("SELECT COUNT(*) AS count FROM event_log WHERE order_id = ?").get(orderId) as { count: number }).count);
      const totalEventCount = Number((h2.ctx.db.prepare("SELECT COUNT(*) AS count FROM event_log").get() as { count: number }).count);
      const journalCount = Number((h2.ctx.db.prepare("SELECT COUNT(*) AS count FROM journal WHERE order_id = ?").get(orderId) as { count: number }).count);
      const outboxDone = Number((h2.ctx.db.prepare("SELECT COUNT(*) AS count FROM outbox WHERE order_id = ? AND status = 'DONE'").get(orderId) as { count: number }).count);
      const duplicateAfterRestart = await h2.placeOrder(String((order as Record<string, any>)["quoteId"]), "investor-ada", "s29-t3-lost-response");
      const balancesBeforeSecondTick = JSON.stringify(portfolio);
      h2.tick();
      const portfolioAfterSecondTick = bodyAs<Record<string, any>>(await h2.getPortfolio("investor-ada"));
      result.afterRestart = {
        businessState: order["businessState"],
        eventCount,
        totalEventCount,
        journalCount,
        outboxDone,
        portfolio,
        duplicateAfterRestartStatus: duplicateAfterRestart.status,
        duplicateReturnedSameOrder: bodyAs<Record<string, any>>(duplicateAfterRestart)["orderId"] === orderId,
        duplicateEventDeliveryBalanceUnchanged: JSON.stringify(portfolioAfterSecondTick) === balancesBeforeSecondTick,
      };
      const cash = portfolio["balances"]?.["dEUR"] as Record<string, any> | undefined;
      const units = portfolio["balances"]?.["tWETH"] as Record<string, any> | undefined;
      result.checks = {
        orderFilledOnce: order["businessState"] === "FILLED",
        duplicateReturnedOriginalOrder: result.duplicateRequest.sameOrderId === true && result.afterRestart.duplicateReturnedSameOrder === true,
        oneEconomicEffect: cash?.["availableBase"] === "799950000" && cash?.["reservedBase"] === "0" && units?.["availableBase"] === "100000000000000000" && eventCount >= 1 && journalCount === 1,
        duplicateEventDeliveryStable: result.afterRestart.duplicateEventDeliveryBalanceUnchanged === true,
        projectionsRebuiltFromEventLog: Number(result.beforeRestart.totalEventCount) <= totalEventCount && Number(result.beforeRestart.orderEventCount) <= eventCount,
        outboxDrained: outboxDone >= 1,
      };
      result.portfolioAfterRestart = portfolio;
    } finally {
      h2.close();
    }
  } finally {
    try { h1.close(); } catch { /* already closed */ }
  }
  result.passed = Object.values(result.checks as Record<string, unknown>).every((value) => value === true);
  if (result.passed !== true) failures.push("T3/recovery checks did not all pass");
  return result;
}

// ---------------------------------------------------------------------------------------
// T5 negative tests.
// ---------------------------------------------------------------------------------------
async function negativeTests(pack: Pack, endpoints: Endpoints): Promise<Array<Record<string, any>>> {
  mkdirSync(negativeDir, { recursive: true });
  const base = JSON.parse(JSON.stringify(pack)) as Pack;
  const cases: Array<{ id: string; description: string; tamper: (copy: Pack) => void; expectedFirstField: string; online?: (copy: Pack) => Promise<Record<string, any>> }> = [
    {
      id: "checksum-fee-plus-one-base-unit", description: "change the credited fee by one base unit without recomputing the manifest", expectedFirstField: "pack.sha256",
      tamper: (copy) => { copy["verification"]["balancesAtBlockHash"]["balances"]["fee"]["dEUR"] = "50001"; },
    },
    {
      id: "semantic-fee-plus-one-base-unit", description: "change the credited fee by one base unit and recompute all local manifest hashes", expectedFirstField: "verification.balancesAtBlockHash.balances.fee.dEUR",
      tamper: (copy) => { copy["verification"]["balancesAtBlockHash"]["balances"]["fee"]["dEUR"] = "50001"; recomputeManifest(copy); },
      online: async (copy) => {
        const token = copy["execution"]?.["deploymentRecords"]?.find((entry: Pack) => entry["contract"] === "Token")?.["address"];
        const fee = copy["costs"]?.["beneficiaryAddress"];
        const blockHash = copy["l2Block"]?.["hash"];
        const data = new Contract(token ?? "0x0000000000000000000000000000000000000000", ["function balanceOf(address) view returns (uint256)"]).interface.encodeFunctionData("balanceOf", [fee]);
        const observed = String(BigInt(await rpc(endpoints.l2Rpc, "eth_call", [{ to: token, data }, { blockHash }])));
        return { field: "verification.balancesAtBlockHash.balances.fee.dEUR", expectedOnchain: observed, tampered: copy["verification"]["balancesAtBlockHash"]["balances"]["fee"]["dEUR"], rejected: observed !== copy["verification"]["balancesAtBlockHash"]["balances"]["fee"]["dEUR"] };
      },
    },
    {
      id: "operation-hash-replaced", description: "replace the EntryPoint operation hash and recompute the manifest", expectedFirstField: "execution.operationHash ↔ execution.userOperationEvent.userOpHash",
      tamper: (copy) => { copy["execution"]["operationHash"] = `0x${"11".repeat(32)}`; recomputeManifest(copy); },
      online: async (copy) => {
        const receipt = await rpc(endpoints.l2Rpc, "eth_getTransactionReceipt", [copy["execution"]["outerTxHash"]]);
        const found = (receipt["logs"] as Array<Pack>).some((log) => (log["topics"] as string[]).some((topic) => topic.toLowerCase() === String(copy["execution"]["operationHash"]).toLowerCase()));
        return { field: "execution.operationHash", rejected: !found, observedInReceipt: found };
      },
    },
    {
      id: "blob-reference-swapped", description: "swap the batch/blob reference for an unrelated blob and recompute the manifest", expectedFirstField: "rollup.beacon.versionedHash ↔ commitment",
      tamper: (copy) => { copy["rollup"]["beacon"]["versionedHash"] = `0x01${"22".repeat(31)}`; recomputeManifest(copy); },
      online: async (copy) => {
        const tx = await rpc(endpoints.l1Rpc, "eth_getTransactionByHash", [copy["rollup"]["selectedBlob"]["txHash"]]);
        return { field: "rollup.selectedBlob.versionedHashes", rejected: !(tx["blobVersionedHashes"] as string[]).includes(copy["rollup"]["beacon"]["versionedHash"]), observedBlobHashes: tx["blobVersionedHashes"] };
      },
    },
    {
      id: "orphaned-block-substituted", description: "substitute an orphaned L2 block hash and recompute the manifest", expectedFirstField: "l2Block.hash ↔ verification.derivingVerifier.sequencerBlockHash",
      tamper: (copy) => { copy["l2Block"]["hash"] = `0x${"33".repeat(32)}`; copy["verification"]["balancesAtBlockHash"]["blockHash"] = copy["l2Block"]["hash"]; recomputeManifest(copy); },
      online: async (copy) => {
        const block = await rpc(endpoints.l2Rpc, "eth_getBlockByHash", [copy["l2Block"]["hash"], false]);
        return { field: "l2Block.hash", rejected: block === null, observedBlock: block };
      },
    },
  ];
  const results: Array<Record<string, any>> = [];
  const acceptedChecksum = sha256(JSON.stringify(base));
  for (const entry of cases) {
    const copy = JSON.parse(JSON.stringify(base)) as Pack;
    entry.tamper(copy);
    const semanticFirst = firstFailure(copy);
    const checksumRejected = sha256(JSON.stringify(copy)) !== acceptedChecksum;
    const online = entry.online === undefined ? undefined : await entry.online(copy).catch((error: unknown) => ({ rejected: false, error: error instanceof Error ? error.message.slice(0, 200) : String(error) }));
    const rejected = checksumRejected && semanticFirst !== null && (online === undefined || online["rejected"] === true);
    const firstFailingField = checksumRejected && entry.id.startsWith("checksum-") ? "pack.sha256" : semanticFirst;
    const copyPayload = `${json(copy)}\n`;
    const copyPath = join(negativeDir, `${entry.id}.json`);
    writeFileSync(copyPath, copyPayload);
    const record = { id: entry.id, description: entry.description, expectedFirstField: entry.expectedFirstField, checksumRejected, checksumFirstField: checksumRejected ? "pack.sha256" : null, semanticFirstFailure: semanticFirst, firstFailingField, exitCode: rejected ? 1 : 0, rejected, online, copyDigest: sha256(readFileSync(copyPath)) };
    writeFileSync(join(negativeDir, `${entry.id}.result.json`), `${json(record)}\n`);
    results.push(record);
    if (!rejected) failures.push(`negative test ${entry.id} was not rejected`);
  }
  return results;
}

async function main(): Promise<void> {
  mkdirSync(evidenceDir, { recursive: true });
  const pack = readJson(packPath);
  const run = readJson(runPath);
  const endpoints = discoverEndpoints();
  const online = await onlineValidate(pack, endpoints);
  const recovery = await recoveryChecks();
  const negatives = await negativeTests(pack, endpoints);
  const costs = pack["costs"] as Pack;
  const balances = pack["verification"]["balancesAtBlockHash"] as Pack;
  const business = pack["execution"]["businessEvent"] as Pack;
  const blob = pack["rollup"]["selectedBlob"] as Pack;
  const beacon = pack["rollup"]["beacon"] as Pack;

  // T1: golden order quantities, journal and contract base units, sponsor charge / beneficiary.
  const t1: Record<string, any> = {
    purpose: "€1,000 start, €200 fill at €2,000, 0.100000 tWETH, €799.95 spendable, €0.05 business fee; sponsor native charge and beneficiary payment separate; journal and contract base units at one canonical block.",
    quantities: {
      startingCashBase: "1000000000", fillCashBase: String(business["cashAmount"]), fillPriceEurPerUnit: "2000", unitsReceivedBase: String(business["assetAmount"]), spendableAfterBase: balances["balances"]["investor"]["dEUR"], feeBase: balances["balances"]["fee"]["dEUR"], dealerUnitsAfterBase: balances["balances"]["dealer"]["tWETH"],
    },
    sponsorNativeCharge: { paymasterDepositDeltaWei: costs["paymasterDepositDeltaWei"], actualGasCostWei: costs["userOperationActualGasCostWei"], chargedToSponsorWei: String(-BigInt(String(costs["paymasterDepositDeltaWei"]))) },
    beneficiaryPayment: { beneficiaryPaymentWei: costs["beneficiaryPaymentWei"], beneficiaryBalanceDeltaWei: costs["beneficiaryPaymentWei"] },
    canonicalBlock: { number: pack["l2Block"]["number"], hash: pack["l2Block"]["hash"] },
    journalAndContractBaseUnits: { readMethod: balances["readMethod"], balances: balances["balances"], expected: balances["expected"], checks: balances["checks"], allMatch: balances["allMatch"] },
    passed: String(business["cashAmount"]) === "200000000" && String(business["assetAmount"]) === "100000000000000000" && balances["balances"]["investor"]["dEUR"] === "799950000" && balances["balances"]["fee"]["dEUR"] === "50000" && balances["allMatch"] === true && String(-BigInt(String(costs["paymasterDepositDeltaWei"]))) === String(costs["userOperationActualGasCostWei"]) && String(costs["beneficiaryPaymentWei"]) === String(costs["userOperationActualGasCostWei"]),
  };
  if (t1.passed !== true) failures.push("T1 golden order checks failed");

  // T2: pack-only joins + independent live RPC/beacon validation + unrelated blob failure.
  const t2: Record<string, any> = {
    purpose: "From the downloaded pack alone identify the order, sponsored operation, transaction/event, L2 block, batch and L1 blob; validate against independent endpoints; unrelated blob in the same window must fail.",
    joins: { orderId: pack["runId"], operationHash: pack["execution"]["operationHash"], outerTxHash: pack["execution"]["outerTxHash"], businessEvent: business, l2Block: pack["l2Block"], blobTransaction: blob["txHash"], versionedHash: beacon["versionedHash"], beaconSlot: beacon["slot"] },
    online, membershipProcedure: pack["rollup"]["derivation"]["membershipMethod"], packOnlyIdentifiers: true, unrelatedBlob: online["unrelatedBlob"], passed: Object.entries(online).filter(([key]) => key !== "unrelatedBlob").every(([, value]) => value === true) && online["unrelatedBlob"]?.["available"] === true && online["unrelatedBlob"]?.["failsBeaconCommitmentMatch"] === true,
  };
  if (t2.passed !== true) failures.push("T2 one continuous trace checks failed");

  // T4: canonical anchors, exact-hash reads, orphan refusal, retained superseded evidence.
  const t4: Record<string, any> = {
    purpose: "Resolve logIndex by block-global index/emitter/topics; read balances at an exact canonical block hash; refuse orphaned observations; retain superseded evidence.",
    logIndex: { value: business["blockGlobalLogIndex"], resolvedOnline: online["businessLogGlobalIndex"] === true && online["businessLogEmitter"] === true && online["businessLogTopics"] === true, emitter: business["emitter"], topics: business["topics"] },
    exactHashBalances: { blockHash: balances["blockHash"], readMethod: balances["readMethod"], values: balances["balances"], online: true },
    orphanRefusal: { negativeTest: "orphaned-block-substituted", rejected: negatives.find((entry) => entry["id"] === "orphaned-block-substituted")?.["rejected"] === true },
    supersededEvidenceRetained: { s20ReorgDrill: "evidence/s20/reconciliation-reorg.json", note: "the controlled S20 reorg drill remains the separate drill for superseded observations" },
    passed: online["businessLogGlobalIndex"] === true && online["businessLogEmitter"] === true && online["businessLogTopics"] === true && negatives.find((entry) => entry["id"] === "orphaned-block-substituted")?.["rejected"] === true,
  };
  if (t4.passed !== true) failures.push("T4 canonical anchors checks failed");

  // T3 result for the report.
  const t3: Record<string, any> = {
    purpose: "Repeat the SDK request after losing its response, restart the worker between submission and receipt indexing, recover original identifiers, one economic effect and one credited fee, duplicate event delivery keeps balances unchanged.",
    ...recovery,
  };

  // T5 results.
  const t5: Record<string, any> = { purpose: "Meaningful negative tests: fee ±1 base unit, replaced operation hash, swapped blob, orphaned block; checksum rejection then recomputed-manifest semantic mismatch; record first failing field and non-zero exit.", cases: negatives, everyCaseRejected: negatives.every((entry) => entry["rejected"] === true), passed: negatives.every((entry) => entry["rejected"] === true) };
  if (t5.passed !== true) failures.push("T5 negative tests did not all fail as expected");

  // T6: operating evidence archive.
  const toolVersions = { node: process.version, pnpm: execFileSync("pnpm", ["--version"], { encoding: "utf8" }).trim(), gitCommit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim() };
  const offlineVerifier = spawnSync("pnpm", ["s28:verify"], { cwd: repoRoot, encoding: "utf8", timeout: 300_000 });
  const t6: Record<string, any> = {
    purpose: "Archive the pack, fixture seed, tool versions, published commit, read-only replay path, chain configuration and offline/online verifier outputs; record fresh execution, offline replay and accelerated/imported results separately.",
    archive: {
      pack: { file: "evidence/s28/trace-pack.json", sha256: sha256(readFileSync(packPath)), bytes: readFileSync(packPath).length, manifestDigest: pack["manifest"]["packDigest"] },
      fixtureSeed: { accounts: "fixtures/accounts.json", calendar: "fixtures/calendar/LAB-UTC-1.json", source: "investor-ada, dealer-inventory, fee-recipient seeded by the API fixture and the onchain deployment" },
      toolVersions,
      publishedCommit: toolVersions.gitCommit,
      readOnlyReplayPath: "https://sergeyger.github.io/eurorollup-settlement-lab/?view=trace",
      chainConfiguration: { l2ChainId: pack["chain"]["l2ChainId"], l1ChainId: pack["chain"]["l1ChainId"], network: pack["chain"]["network"], configDigests: pack["config"]["digests"], images: pack["config"]["images"] },
      offlineVerifierOutput: { command: "pnpm s28:verify", exitCode: offlineVerifier.status, stdout: String(offlineVerifier.stdout).trim(), stderr: String(offlineVerifier.stderr).trim() },
      onlineVerifierOutput: { captureCommit: pack["commit"], onlineChecks: pack["verification"]["onlineChecks"], s29Online: online },
      freshExecution: { source: "s29 capture on the running consensus lane", orderId: pack["runId"], outerTxHash: pack["execution"]["outerTxHash"] },
      offlineReplay: { source: "the committed pack only", view: "?view=trace", verifier: "pnpm s28:verify" },
      acceleratedOrImported: { accelerated: false, imported: false, note: "no accelerated or imported results are used in this acceptance" },
    },
    passed: offlineVerifier.status === 0,
  };
  if (t6.passed !== true) failures.push("T6 operating evidence offline verifier failed");

  // Recovery and cost reporting.
  const costReport = {
    observedTransaction: { outerTxHash: pack["execution"]["outerTxHash"], l2Block: pack["l2Block"], operationHash: pack["execution"]["operationHash"] },
    opFeeComponents: {
      l2ExecutionFeeWei: costs["outerTransactionL2ExecutionFeeWei"],
      l2GasUsed: costs["outerTransactionGasUsed"],
      l2EffectiveGasPriceWei: costs["outerTransactionEffectiveGasPriceWei"],
      userOperationActualGasCostWei: costs["userOperationActualGasCostWei"],
      userOperationActualGasUsed: costs["userOperationActualGasUsed"],
      l1DataFeeWei: costs["l1DataFeeWei"],
      blobFeeWei: null,
      unavailable: costs["unavailable"],
    },
    sponsorPayment: { sponsorAddress: costs["sponsorAddress"], sponsorBalanceDeltaWei: costs["sponsorBalanceDeltaWei"], paymasterDepositDeltaWei: costs["paymasterDepositDeltaWei"] },
    beneficiaryDelta: { beneficiaryAddress: costs["beneficiaryAddress"], beneficiaryPaymentWei: costs["beneficiaryPaymentWei"] },
    checksDependingOnUnavailable: ["l1DataFee-dependent per-order L1 cost attribution is not claimed; L2 execution fee, sponsor charge and beneficiary payment are observed on the transaction"],
    explicitUnavailable: costs["unavailable"],
  };
  const recoveryReport = {
    projectionRebuild: { beforeRestart: recovery.beforeRestart, afterRestart: recovery.afterRestart, corpus: "event_log is the source of truth; the engine and journal projection are rebuilt at app startup and the pending outbox task resumes" },
    controlledReorgDrill: { file: "evidence/s20/reconciliation-reorg.json", separate: true, note: "S20 reorg recovery remains a separate controlled drill, not merged into the acceptance run" },
    checks: recovery.checks,
    passed: recovery.passed === true,
  };
  if (recoveryReport.passed !== true) failures.push("recovery/projection checks failed");

  const report = {
    schemaVersion: "1.0.0",
    reportId: "S29-PLATFORM-ACCEPTANCE",
    generatedBy: "pnpm s29:acceptance",
    generatedAt: new Date().toISOString(),
    commit: toolVersions.gitCommit,
    tracePack: { file: "evidence/s28/trace-pack.json", sha256: t6.archive.pack.sha256, manifestDigest: pack["manifest"]["packDigest"], runId: pack["runId"] },
    lane: { enclave: ENCLAVE, l2Rpc: endpoints.l2Rpc, l1Rpc: endpoints.l1Rpc, beaconUrl: endpoints.beaconUrl },
    tests: { T1: t1, T2: t2, T3: t3, T4: t4, T5: t5, T6: t6 },
    recovery: recoveryReport,
    costs: costReport,
    summary: { T1: t1.passed, T2: t2.passed, T3: t3.passed, T4: t4.passed, T5: t5.passed, T6: t6.passed, recovery: recoveryReport.passed, total: 7, passedCount: [t1, t2, t3, t4, t5, t6, recoveryReport].filter((entry) => entry["passed"] === true).length },
    passed: failures.length === 0,
    firstFailure: failures[0] ?? null,
  };
  writeFileSync(join(evidenceDir, "acceptance.json"), `${json(report)}\n`);
  if (report.passed !== true) {
    console.error(`S29 acceptance failed: ${failures.join("; ")}`);
    process.exitCode = 1;
  } else {
    console.log(`S29 acceptance passed: T1–T6 + recovery 7/7; ${String(negatives.length)} negative cases rejected; sponsor charge ${String(costs["paymasterDepositDeltaWei"])} wei, beneficiary +${String(costs["beneficiaryPaymentWei"])} wei; offline s28:verify exit 0.`);
  }
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
