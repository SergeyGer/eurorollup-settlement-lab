/**
 * S30 / BENCH-01 contract-backed per-order unsafe-to-safe benchmark.
 *
 * Corrects the S21 experiment: every sample is per-order `first safe observation - first
 * unsafe observation`, observed by polling the OP node sync status and matching the order's
 * exact L2 block hash on both the unsafe and safe chains. The workload is 200 settlement
 * contract calls per run on the controlled local OP Stack devnet, run three times at channel
 * durations of 4 and 12 L1 blocks with the same seed/logical payloads, fresh investor/dealer
 * state and identical fee/DA/deployment controls. The driver retains raw per-order samples,
 * head-observation history, L1 batch receipts and a machine-readable table; it publishes
 * per-run variation, nearest-rank p50/p95 over the disclosed denominator, cost per successful
 * order and the corrected channel-duration selection.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Contract, ContractFactory, JsonRpcProvider, MaxUint256, Wallet, keccak256, toUtf8Bytes } from "ethers";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const evidenceDir = join(repoRoot, "evidence", "s30");
const rawDir = join(evidenceDir, "raw");
const workDir = join(repoRoot, "tmp-s30");
const envPath = join(repoRoot, ".devnet-local", "run", "env.json");
const rollupPath = join(repoRoot, ".devnet-local", "run", "rollup.json");
const ORDER_COUNT = 200;
const WAVES = 10;
const WAVE_DELAY_MS = 100;
const RUNS_PER_SETTING = 3;
const SETTINGS = [4, 12] as const;
const LATENCY_TARGET_MS = 240_000;
const POLL_MS = 200;
const SHAFE_WAIT_MS = 300_000;
const CASH_UNIT = 1_000_000n;
const SPOT_UNIT = 1_000_000_000_000_000_000n;
const SEEDS: Record<number, number[]> = { 4: [3000401, 3000402, 3000403], 12: [3001201, 3001202, 3001203] };
const json = (value: unknown): string => JSON.stringify(value, (_k, item: unknown) => (typeof item === "bigint" ? item.toString() : item), 2);
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const nowIso = (): string => new Date().toISOString();
const mono = (): number => Number(process.hrtime.bigint() / 1_000_000n);

function docker(args: string[]): string { return execFileSync("docker", args, { encoding: "utf8" }).trim(); }
function dockerNames(): string[] { return docker(["ps", "--format", "{{.Names}}"]).split("\n").filter(Boolean); }
async function rpc(url: string, method: string, params: unknown[] = []): Promise<any> {
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const body = (await response.json()) as { result?: unknown; error?: unknown };
  if (body.error !== undefined) throw new Error(`${method}: ${JSON.stringify(body.error)}`);
  return body.result;
}
async function waitFor(condition: () => Promise<boolean>, timeoutMs: number, label: string, intervalMs = 500): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await condition()) return;
    await sleep(intervalMs);
  }
  throw new Error(`timed out waiting for ${label}`);
}
function nearestRank(samples: readonly number[], percentile: number): number {
  if (samples.length === 0) throw new Error("cannot compute a percentile over an empty denominator");
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.max(1, Math.ceil((percentile / 100) * sorted.length)) - 1]!;
}
function loadContract(name: string): { abi: unknown[]; bytecode: string } {
  const parsed = JSON.parse(readFileSync(join(repoRoot, "contracts", "out", `${name}.sol`, `${name}.json`), "utf8")) as { abi: unknown[]; bytecode: { object: string } };
  return { abi: parsed.abi, bytecode: parsed.bytecode.object };
}
type AnyContract = Record<string, any>;
const txRows: Array<Record<string, any>> = [];

interface Lane { l1Rpc: string; l2Rpc: string; nodeRpc: string; inbox: string; batcherKey: string; batcherImage: string; chainId: number; portal: string; keys: Record<string, string>; provider: JsonRpcProvider; l1Provider: JsonRpcProvider }

async function discoverLane(): Promise<Lane> {
  if (!existsSync(envPath)) throw new Error("the controlled local devnet is not running; run pnpm devnet:up first");
  const env = JSON.parse(readFileSync(envPath, "utf8")) as Record<string, any>;
  const rollup = JSON.parse(readFileSync(rollupPath, "utf8")) as Record<string, any>;
  const provider = new JsonRpcProvider(String(env["l2Rpc"]), undefined, { staticNetwork: true });
  const l1Provider = new JsonRpcProvider(String(env["l1Rpc"]), undefined, { staticNetwork: true });
  const chainId = Number(await rpc(String(env["l2Rpc"]), "eth_chainId"));
  if (chainId !== 16584) throw new Error(`unexpected L2 chain id ${String(chainId)}`);
  const batcherName = dockerNames().find((name) => name.includes("op-batcher-local"));
  const batcherImage = batcherName === undefined ? "us-docker.pkg.dev/oplabs-tools-artifacts/images/op-batcher:v1.16.11" : docker(["inspect", batcherName, "--format", "{{.Config.Image}}"]);
  return { l1Rpc: String(env["l1Rpc"]), l2Rpc: String(env["l2Rpc"]), nodeRpc: String(env["nodeRpc"]), inbox: String(rollup["batch_inbox_address"]).toLowerCase(), batcherKey: String(env["keys"]["batcher"]), batcherImage, chainId, portal: String(env["portal"]), keys: env["keys"] as Record<string, string>, provider, l1Provider };
}

function startBatcher(lane: Lane, maxChannelDuration: number): void {
  for (const name of dockerNames().filter((entry) => entry.includes("op-batcher-local") || entry.includes("op-batcher-16584") || entry === "s30-batcher")) spawnSync("docker", ["rm", "-f", name], { stdio: "ignore" });
  docker(["run", "-d", "--name", "s30-batcher", "--network", "host", lane.batcherImage, "op-batcher",
    `--l1-eth-rpc=${lane.l1Rpc}`, `--l2-eth-rpc=${lane.l2Rpc}`, `--rollup-rpc=${lane.nodeRpc}`, `--private-key=${lane.batcherKey}`,
    "--data-availability-type=calldata", "--throttle.unsafe-da-bytes-lower-threshold=0",
    `--max-channel-duration=${String(maxChannelDuration)}`, "--poll-interval=1s", "--num-confirmations=1",
    "--sub-safety-margin=2", "--resubmission-timeout=20s",
    "--rpc.addr=0.0.0.0", "--rpc.port=9548", "--rpc.enable-admin", "--log.level=info"]);
  if (!dockerNames().includes("s30-batcher")) throw new Error("custom batcher did not stay running");
}

async function deploySettlement(lane: Lane): Promise<Record<string, any>> {
  const deployer = new Wallet(lane.keys["deployer"]!, lane.provider);
  if ((await lane.provider.getBalance(deployer.address)) < 5n * 10n ** 17n) {
    const l1Wallet = new Wallet(lane.keys["deployer"]!, lane.l1Provider);
    const portal = new Contract(lane.portal, ["function depositTransaction(address _to, uint256 _value, uint64 _gasLimit, bool _isCreation, bytes _data) payable"], l1Wallet);
    const deposit = await portal.depositTransaction(deployer.address, 10n * 10n ** 18n, 300_000n, false, "0x", { value: 10n * 10n ** 18n });
    await deposit.wait();
    await waitFor(async () => (await lane.provider.getBalance(deployer.address)) > 2n * 10n ** 18n, 300_000, "bridged L2 gas for the S30 deployer", 2_000);
  }
  const deployments: Array<Record<string, any>> = [];
  const deploy = async (name: string, args: readonly unknown[]): Promise<AnyContract> => {
    const artifact = loadContract(name);
    const factory = new ContractFactory(artifact.abi, artifact.bytecode, deployer);
    const contract = (await factory.deploy(...args)) as unknown as AnyContract;
    const receipt = (await contract.deploymentTransaction()!.wait())!;
    deployments.push({ name, address: await contract.getAddress(), txHash: receipt.hash, blockNumber: receipt.blockNumber, abiDigest: sha256(JSON.stringify(artifact.abi)) });
    return contract;
  };
  const cash = (await deploy("Token", ["S30 euro cash", "dEUR", 6])) as AnyContract;
  const spot = (await deploy("Token", ["S30 wrapped ETH", "tWETH", 18])) as AnyContract;
  const fund = (await deploy("RestrictedShare", ["S30 fund unit", "eFUND", 6, deployer.address])) as AnyContract;
  const escrow = (await deploy("Escrow", [await cash.getAddress()])) as AnyContract;
  const fee = Wallet.createRandom();
  const settlement = (await deploy("DvPSettlement", [await cash.getAddress(), await spot.getAddress(), await fund.getAddress(), await escrow.getAddress(), fee.address, deployer.address])) as AnyContract;
  const orderEntry = (await deploy("RetailOrderEntry", [await settlement.getAddress()])) as AnyContract;
  await (await escrow.setOperator(await settlement.getAddress())).wait();
  await (await settlement.setOperator(await orderEntry.getAddress())).wait();
  return { cash, spot, escrow, settlement, orderEntry, fee, deployments, deployer };
}

interface RunSetup { investor: Wallet; dealer: Wallet; orderEntry: AnyContract; cash: AnyContract; spot: AnyContract; settlementAddress: string; deploymentDigests: Array<Record<string, any>> }

async function prepareRunState(lane: Lane, deployment: Record<string, any>, seed: number, runId: string): Promise<RunSetup> {
  const deployer = new Wallet(lane.keys["deployer"]!, lane.provider);
  const investorRandom = Wallet.createRandom();
  const dealerRandom = Wallet.createRandom();
  const investor = new Wallet(investorRandom.privateKey, lane.provider);
  const dealer = new Wallet(dealerRandom.privateKey, lane.provider);
  console.log(`  funding run wallets ${investor.address} / ${dealer.address}`);
  await (await deployer.sendTransaction({ to: investor.address, value: 12n * 10n ** 16n, maxFeePerGas: 2_000_000_000n, maxPriorityFeePerGas: 1_000_000_000n })).wait();
  await (await deployer.sendTransaction({ to: dealer.address, value: 5n * 10n ** 15n, maxFeePerGas: 2_000_000_000n, maxPriorityFeePerGas: 1_000_000_000n })).wait();
  const cash = deployment.cash as AnyContract;
  const spot = deployment.spot as AnyContract;
  const orderEntry = deployment.orderEntry as AnyContract;
  const settlementAddress = await (deployment.settlement as AnyContract).getAddress();
  // Each run gets a clean investor/dealer namespace; the contract deployment is shared but
  // every order id and balance movement belongs to this run.
  console.log("  minting run balances");
  await (await cash.mint(investor.address, 50_000n * CASH_UNIT)).wait();
  await (await spot.mint(dealer.address, 25n * SPOT_UNIT)).wait();
  console.log("  approving settlement");
  await (await cash.connect(investor).approve(settlementAddress, MaxUint256)).wait();
  await (await spot.connect(dealer).approve(settlementAddress, MaxUint256)).wait();
  console.log("  run state ready");
  return { investor, dealer, orderEntry, cash, spot, settlementAddress, deploymentDigests: deployment.deployments };
}

interface PollRecord { atMs: number; atUtc: string; unsafeNumber: number; unsafeHash: string; safeNumber: number; safeHash: string }

/** Polls the node sync status, records every newly observed unsafe/safe block hash and keeps
 * per-block first-observation monotonic/UTC timestamps for per-order correlation. */
function startPoller(lane: Lane, initialUnsafe: number, initialSafe: number): { stop: () => void; polls: PollRecord[]; unsafeBlocks: Map<number, { hash: string; parentHash: string; observedAtMs: number; observedAtUtc: string }>; safeBlocks: Map<number, { hash: string; parentHash: string; observedAtMs: number; observedAtUtc: string }> } {
  const polls: PollRecord[] = [];
  const unsafeBlocks = new Map<number, { hash: string; parentHash: string; observedAtMs: number; observedAtUtc: string }>();
  const safeBlocks = new Map<number, { hash: string; parentHash: string; observedAtMs: number; observedAtUtc: string }>();
  let lastUnsafe = initialUnsafe;
  let lastSafe = initialSafe;
  let stopped = false;
  let polling = false;
  const poll = async (): Promise<void> => {
    const status = (await rpc(lane.nodeRpc, "optimism_syncStatus")) as Record<string, any>;
    const unsafeNumber = Number(status["unsafe_l2"]["number"]);
    const safeNumber = Number(status["safe_l2"]["number"]);
    const atMs = mono();
    const atUtc = nowIso();
    polls.push({ atMs, atUtc, unsafeNumber, unsafeHash: String(status["unsafe_l2"]["hash"]), safeNumber, safeHash: String(status["safe_l2"]["hash"]) });
    for (let number = lastUnsafe + 1; number <= unsafeNumber; number++) {
      if (unsafeBlocks.has(number)) continue;
      const block = (await rpc(lane.l2Rpc, "eth_getBlockByNumber", [`0x${number.toString(16)}`, false])) as Record<string, any> | null;
      if (block !== null) unsafeBlocks.set(number, { hash: String(block["hash"]), parentHash: String(block["parentHash"]), observedAtMs: atMs, observedAtUtc: atUtc });
    }
    for (let number = lastSafe + 1; number <= safeNumber; number++) {
      if (safeBlocks.has(number)) continue;
      const block = (await rpc(lane.l2Rpc, "eth_getBlockByNumber", [`0x${number.toString(16)}`, false])) as Record<string, any> | null;
      if (block !== null) safeBlocks.set(number, { hash: String(block["hash"]), parentHash: String(block["parentHash"]), observedAtMs: atMs, observedAtUtc: atUtc });
    }
    lastUnsafe = Math.max(lastUnsafe, unsafeNumber);
    lastSafe = Math.max(lastSafe, safeNumber);
  };
  const timer = setInterval(() => { if (!stopped && !polling) { polling = true; void poll().catch(() => undefined).finally(() => { polling = false; }); } }, POLL_MS);
  return { stop: () => { stopped = true; clearInterval(timer); }, polls, unsafeBlocks, safeBlocks };
}

async function batchTransactions(lane: Lane, fromBlock: number): Promise<Array<Record<string, any>>> {
  const details: Array<Record<string, any>> = [];
  const head = Number(await rpc(lane.l1Rpc, "eth_blockNumber"));
  for (let blockNumber = fromBlock; blockNumber <= head; blockNumber++) {
    const block = (await rpc(lane.l1Rpc, "eth_getBlockByNumber", [`0x${blockNumber.toString(16)}`, true])) as Record<string, any> | null;
    if (block === null) continue;
    for (const tx of (block["transactions"] as Array<Record<string, any>>) ?? []) {
      if (String(tx["to"]).toLowerCase() !== lane.inbox) continue;
      const receipt = (await rpc(lane.l1Rpc, "eth_getTransactionReceipt", [tx["hash"]])) as Record<string, any> | null;
      const gasUsed = BigInt(receipt?.["gasUsed"] ?? "0x0");
      const effectiveGasPrice = BigInt(receipt?.["effectiveGasPrice"] ?? "0x0");
      const blobGasUsed = BigInt(receipt?.["blobGasUsed"] ?? "0x0");
      const blobGasPrice = BigInt(receipt?.["blobGasPrice"] ?? "0x0");
      const blobVersionedHashes = (tx["blobVersionedHashes"] as string[] | undefined) ?? [];
      const calldataBytes = Math.max(0, (String(tx["input"] ?? "0x").length - 2) / 2);
      details.push({ txHash: String(tx["hash"]), blockNumber, blockHash: String(block["hash"]), blockTimestamp: Number(block["timestamp"]), type: Number(tx["type"]), blobCount: blobVersionedHashes.length, calldataBytes, gasUsed: gasUsed.toString(), effectiveGasPriceWei: effectiveGasPrice.toString(), blobGasUsed: blobGasUsed.toString(), blobGasPriceWei: blobGasPrice.toString(), costWei: (gasUsed * effectiveGasPrice + blobGasUsed * blobGasPrice).toString() });
    }
  }
  return details;
}

async function main(): Promise<void> {
  mkdirSync(evidenceDir, { recursive: true });
  mkdirSync(rawDir, { recursive: true });
  mkdirSync(workDir, { recursive: true });
  const lane = await discoverLane();
  const deployment = await deploySettlement(lane);
  const runs: Array<Record<string, any>> = [];
  for (const setting of SETTINGS) {
    startBatcher(lane, setting);
    await sleep(5_000);
    for (let runIndex = 0; runIndex < RUNS_PER_SETTING; runIndex++) {
      const runId = `D${String(setting)}-R${String(runIndex + 1)}`;
      const seed = SEEDS[setting]![runIndex]!;
      console.log(`run ${runId}: preparing fresh state (seed ${String(seed)})`);
      const setup = await prepareRunState(lane, deployment, seed, runId);
      const runStartMs = mono();
      const runStartUtc = nowIso();
      const startL1 = Number(await rpc(lane.l1Rpc, "eth_blockNumber"));
      const startNonce = await lane.provider.getTransactionCount(setup.investor.address, "pending");
      const startUnsafe = (await rpc(lane.nodeRpc, "optimism_syncStatus")) as Record<string, any>;
      const poller = startPoller(lane, Number(startUnsafe["unsafe_l2"]["number"]), Number(startUnsafe["safe_l2"]["number"]));
      const orders: Array<Record<string, any>> = [];
      const waveStarts: Array<{ wave: number; intendedAtMs: number; actualAtMs: number; actualAtUtc: string; deviationMs: number }> = [];
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 3_600);
      const sendWave = async (wave: number): Promise<void> => {
        const intendedAtMs = runStartMs + wave * WAVE_DELAY_MS;
        const waitMs = intendedAtMs - mono();
        if (waitMs > 0) await sleep(waitMs);
        const actualAtMs = mono();
        waveStarts.push({ wave, intendedAtMs, actualAtMs, actualAtUtc: nowIso(), deviationMs: actualAtMs - intendedAtMs });
        const submissions: Array<Promise<void>> = [];
        for (let index = wave * (ORDER_COUNT / WAVES); index < (wave + 1) * (ORDER_COUNT / WAVES); index++) {
          const orderId = keccak256(toUtf8Bytes(`s30:${String(setting)}:${String(runIndex)}:${String(seed)}:${String(index)}`));
          const order: Record<string, any> = { index, orderId, wave, submittedAtMs: mono(), submittedAtUtc: nowIso(), txHash: null, status: "submitted" };
          orders.push(order);
          submissions.push((async () => {
            let tx: Record<string, any> | null = null;
            for (let attempt = 0; attempt < 180 && tx === null; attempt++) {
              try {
                tx = await (setup.orderEntry.connect(setup.investor) as unknown as AnyContract).submitSpotOrder(orderId, setup.dealer.address, 200n * CASH_UNIT, 50_000n, SPOT_UNIT / 10n, deadline, { maxFeePerGas: 2_000_000_000n, maxPriorityFeePerGas: 1_000_000_000n, gasLimit: 500_000n, nonce: startNonce + index });
              } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                if (!message.includes("txpool is full") && !message.includes("already known") && !message.includes("nonce too low") && !message.includes("replacement transaction underpriced")) throw error;
                await sleep(500);
              }
            }
            if (tx === null) throw new Error(`order ${String(index)} could not be submitted after retries`);
            order.txHash = tx.hash;
          })());
        }
        await Promise.all(submissions);
        await sleep(10);
      };
      for (let wave = 0; wave < WAVES; wave++) await sendWave(wave);
      // Wait for the receipts, then for the exact block hashes to be observed on both the
      // unsafe and the safe chain. The observation times come from the poll history (not from
      // this wait); a receipt is only an inclusion input.
      await waitFor(async () => {
        const receipts = await Promise.all(orders.map((order) => order.txHash === null ? Promise.resolve(null) : lane.provider.getTransactionReceipt(order.txHash)));
        orders.forEach((order, index) => { const receipt = receipts[index]; if (order.status !== "submitted" || receipt === null) return; (order as Record<string, any>).blockNumber = receipt.blockNumber; (order as Record<string, any>).blockHash = receipt.blockHash; (order as Record<string, any>).receiptStatus = receipt.status; (order as Record<string, any>).receiptAtMs = mono(); (order as Record<string, any>).receiptAtUtc = nowIso(); (order as Record<string, any>).status = receipt.status === 1 ? "included" : "reverted"; });
        return orders.every((order) => order.status !== "submitted");
      }, 300_000, `${runId}: transaction receipts`, 500);
      const maxBlock = Math.max(...orders.map((order) => Number(order.blockNumber ?? 0)));
      await waitFor(async () => {
        const status = (await rpc(lane.nodeRpc, "optimism_syncStatus")) as Record<string, any>;
        return Number(status["safe_l2"]["number"]) >= maxBlock;
      }, SHAFE_WAIT_MS, `${runId}: safe head >= ${String(maxBlock)}`, 500);
      // The poll history is the measurement source: wait until every order block hash has
      // actually been observed on both chains before stopping the poller.
      await waitFor(async () => orders.every((order) => order.status !== "included" || (poller.unsafeBlocks.has(Number(order.blockNumber)) && poller.safeBlocks.has(Number(order.blockNumber)))), 60_000, `${runId}: order blocks observed on both chains`, 250).catch(() => undefined);
      await sleep(500);
      poller.stop();
      const finalStatus = (await rpc(lane.nodeRpc, "optimism_syncStatus")) as Record<string, any>;
      const safeHead = Number(finalStatus["safe_l2"]["number"]);
      for (const order of orders) {
        if (order.status !== "included") continue;
        const unsafe = poller.unsafeBlocks.get(Number(order.blockNumber));
        const safe = poller.safeBlocks.get(Number(order.blockNumber));
        if (unsafe !== undefined && unsafe.hash.toLowerCase() === String(order.blockHash).toLowerCase()) { order.unsafeObservedAtMs = unsafe.observedAtMs; order.unsafeObservedAtUtc = unsafe.observedAtUtc; }
        if (safe !== undefined && safe.hash.toLowerCase() === String(order.blockHash).toLowerCase()) { order.safeObservedAtMs = safe.observedAtMs; order.safeObservedAtUtc = safe.observedAtUtc; }
        if (order.unsafeObservedAtMs === undefined) order.status = "unobserved-unsafe";
        else if (order.safeObservedAtMs === undefined) order.status = "unobserved-safe";
        else {
          order.status = "success";
          order.latencyMs = order.safeObservedAtMs - order.unsafeObservedAtMs;
          order.queueingMs = order.unsafeObservedAtMs - order.submittedAtMs;
          order.submissionToSafeMs = order.safeObservedAtMs - order.submittedAtMs;
        }
      }
      const batchTxs = await batchTransactions(lane, startL1);
      const uniqueBatch = [...new Map(batchTxs.map((tx) => [tx.txHash, tx])).values()];
      const l1ExpenditureWei = uniqueBatch.reduce((sum, tx) => sum + BigInt(tx.costWei), 0n);
      const successful = orders.filter((order) => order.status === "success");
      const reverted = orders.filter((order) => order.status === "reverted");
      const orphaned = orders.filter((order) => order.status === "unobserved-unsafe" || order.status === "unobserved-safe");
      const unobserved = orders.filter((order) => order.status === "submitted");
      const batchBytes = uniqueBatch.reduce((sum, tx) => sum + tx.calldataBytes + tx.blobCount * 131_072, 0);
      const run = {
        runId, settingBlocks: setting, seed, runStartUtc, runStartMs, startL1, startUnsafe: startUnsafe["unsafe_l2"], safeHeadAtStop: safeHead,
        chainId: lane.chainId, daMode: "calldata", laneMode: "local-op-stack-devnet",
        namespace: { investor: setup.investor.address, dealer: setup.dealer.address, settlement: setup.settlementAddress, deploymentDigests: setup.deploymentDigests },
        arrivalSchedule: { orders: ORDER_COUNT, waves: WAVES, waveSize: ORDER_COUNT / WAVES, intendedDelayBetweenWavesMs: WAVE_DELAY_MS, realizedWaves: waveStarts },
        feeInputs: { maxFeePerGasWei: "2000000000", maxPriorityFeePerGasWei: "1000000000" },
        methodology: {
          observationCadenceMs: POLL_MS, clock: "one monotonic hrtime clock per run with UTC correlation timestamps",
          latencyDefinition: "first observed safe-chain time of the order block hash minus first observed unsafe-chain time of the same hash",
          unsafeObservationSource: "polling optimism_syncStatus and recording newly observed canonical unsafe blocks by number/hash", safeObservationSource: "polling optimism_syncStatus and recording newly observed safe-chain blocks by number/hash",
          replacementHandling: "a replaced block hash would never appear on the safe chain and is classified as orphaned/unobserved; observation is correlated by block hash, not head height",
        },
        counts: { scheduled: ORDER_COUNT, submitted: orders.filter((order) => order.txHash !== null).length, successful: successful.length, failed: reverted.length, orphaned: orphaned.length, unobserved: unobserved.length, rightCensored: unobserved.length },
        samples: orders.map((order) => ({ index: order.index, orderId: order.orderId, wave: order.wave, status: order.status, txHash: order.txHash, blockNumber: order.blockNumber ?? null, blockHash: order.blockHash ?? null, submittedAtUtc: order.submittedAtUtc, unsafeObservedAtUtc: order.unsafeObservedAtUtc ?? null, safeObservedAtUtc: order.safeObservedAtUtc ?? null, latencyMs: order.latencyMs ?? null, queueingMs: order.queueingMs ?? null, submissionToSafeMs: order.submissionToSafeMs ?? null })),
        polls: poller.polls,
        batch: { txCount: uniqueBatch.length, bytes: batchBytes, fillRatio: Number(Math.min(1, batchBytes / 131_072).toFixed(4)), fillDefinition: "batch data bytes / 131072 (blob-equivalent); calldata workload", txs: uniqueBatch },
        l1ExpenditureWei: l1ExpenditureWei.toString(),
        perSuccessCostWei: successful.length === 0 ? null : (l1ExpenditureWei / BigInt(successful.length)).toString(),
        latency: { eligibleDenominator: successful.length, p50Ms: successful.length === 0 ? null : nearestRank(successful.map((order) => order.latencyMs as number), 50), p95Ms: successful.length === 0 ? null : nearestRank(successful.map((order) => order.latencyMs as number), 95) },
      };
      const rawPath = join(rawDir, `${runId}.json`);
      writeFileSync(rawPath, `${json(run)}\n`);
      runs.push(run);
      console.log(`run ${runId}: success=${String(successful.length)}/${String(ORDER_COUNT)} p50=${String(run.latency.p50Ms)}ms p95=${String(run.latency.p95Ms)}ms cost/success=${String(run.perSuccessCostWei)} wei batchTxs=${String(uniqueBatch.length)}`);
      if (successful.length !== ORDER_COUNT) console.log(`  non-success statuses: ${json({ reverted: reverted.length, orphaned: orphaned.length, unobserved: unobserved.length })}`);
      await sleep(3_000);
    }
  }
  // Machine-readable sample table (JSONL) for all runs.
  const sampleLines = runs.flatMap((run) => (run.samples as Array<Record<string, any>>).map((sample) => ({ runId: run.runId, settingBlocks: run.settingBlocks, seed: run.seed, ...sample })));
  writeFileSync(join(evidenceDir, "samples.jsonl"), sampleLines.map((line) => JSON.stringify(line)).join("\n") + "\n");
  const aggregate = SETTINGS.map((setting) => {
    const settingRuns = runs.filter((run) => run.settingBlocks === setting);
    const eligible = settingRuns.flatMap((run) => (run.samples as Array<Record<string, any>>).filter((sample) => sample["status"] === "success").map((sample) => Number(sample["latencyMs"])));
    const perRun = settingRuns.map((run) => ({ runId: run.runId, eligible: run.latency.eligibleDenominator, p50Ms: run.latency.p50Ms, p95Ms: run.latency.p95Ms, perSuccessCostWei: run.perSuccessCostWei }));
    const meanCost = settingRuns.reduce((sum, run) => sum + BigInt(String(run.perSuccessCostWei)), 0n) / BigInt(settingRuns.length);
    const p95 = nearestRank(eligible, 95);
    return { settingBlocks: setting, runs: settingRuns.length, samples: eligible.length, denominator: eligible.length, p50Ms: nearestRank(eligible, 50), p95Ms: p95, percentileMethod: "nearest-rank over successful eligible samples within the setting (rank = ceil(p/100 * n))", meetsTarget: p95 <= LATENCY_TARGET_MS, meanPerSuccessCostWei: meanCost.toString(), perRun };
  });
  const qualifying = aggregate.filter((entry) => entry.meetsTarget);
  const selected = qualifying.length === 0 ? null : qualifying.reduce((best, current) => (BigInt(current.meanPerSuccessCostWei) < BigInt(best.meanPerSuccessCostWei) ? current : best));
  const chosenTradeoff = selected ?? aggregate.reduce((best, current) => (current.p95Ms < best.p95Ms ? current : best));
  const evidence = {
    schemaVersion: "1.0.0",
    reportId: "S30-BENCH-01-contract-backed-per-order-latency",
    packId: "S30",
    generatedBy: "pnpm s30:run",
    generatedAt: nowIso(),
    commit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim(),
    lane: { mode: "local-op-stack-devnet", l2ChainId: lane.chainId, l1: lane.l1Rpc, l2: lane.l2Rpc, node: lane.nodeRpc, daMode: "calldata", batcherImage: lane.batcherImage, deployment: deployment.deployments },
    controls: { orderCount: ORDER_COUNT, runsPerSetting: RUNS_PER_SETTING, settingsBlocks: SETTINGS, seedSchedule: SEEDS, logicalOrderPayload: "RetailOrderEntry.submitSpotOrder €200 dEUR / €0.05 fee / 0.1 tWETH", arrivalSchedule: { waves: WAVES, waveSize: ORDER_COUNT / WAVES, intendedDelayBetweenWavesMs: WAVE_DELAY_MS }, feeInputs: { maxFeePerGasWei: "2000000000", maxPriorityFeePerGasWei: "1000000000" }, latencyTargetMs: LATENCY_TARGET_MS, percentileMethod: "nearest-rank per setting over successful eligible samples; rank = ceil(p/100 * n); denominator disclosed" },
    aggregate,
    selection: { baselineTagSelectionBlocks: 4, baselineNote: "the v1.2.0 tag reported four L1 blocks from the historical 68.544 s / 68.513 s simple-transfer measurements; those are retained only as historical measurements and this corrected contract-backed decision may differ", qualifyingSettings: qualifying.map((entry) => entry.settingBlocks), selectedSettingBlocks: selected?.settingBlocks ?? null, miss: selected === null, missReason: selected === null ? `no setting met p95 <= ${String(LATENCY_TARGET_MS)} ms` : null, chosenTradeoffSettingBlocks: chosenTradeoff.settingBlocks, chosenTradeoffReason: selected === null ? "chosen for the lowest p95 when no setting met the latency target; the miss and trade-off are published" : "lowest mean per-success cost among settings whose verified p95 <= 240000 ms", decisionChangedFromBaseline: (selected?.settingBlocks ?? null) !== 4 },
    passed: runs.length === SETTINGS.length * RUNS_PER_SETTING && runs.every((run) => run.batch.txCount > 0 && run.latency.eligibleDenominator > 0) && aggregate.some((entry) => entry.meetsTarget),
    limitations: [
      "The workload runs on the controlled local OP Stack devnet; latency values are test-lane values, not production latency.",
      "Each order is a settlement-contract call through RetailOrderEntry with identical logical payloads; the contract path and calldata posting are exercised, while L1 fee-market variability and unrelated traffic are not modelled.",
      "Batch fill uses blob-equivalent bytes; calldata lane cost includes execution gas and calldata gas only, not blob gas.",
      "Orders that were never successfully correlated by block hash on both chains remain visible with their non-success status and are excluded from the latency denominator.",
    ],
    notes: [
      "Six raw run files are stored under evidence/s30/raw/ and the machine-readable per-order table in evidence/s30/samples.jsonl; the summary can be rebuilt from them.",
      "Latency uses one monotonic clock per run plus UTC timestamps; observation resolution is 200 ms and the raw poll history is retained in every raw run.",
    ],
  };
  writeFileSync(join(evidenceDir, "benchmark.json"), `${json(evidence)}\n`);
  console.log(`wrote evidence/s30/benchmark.json passed=${String(evidence.passed)} selected=${String(selected?.settingBlocks ?? null)} miss=${String(selected === null)}`);
  if (!evidence.passed) process.exitCode = 1;
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
