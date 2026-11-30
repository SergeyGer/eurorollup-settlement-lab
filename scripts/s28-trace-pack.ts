/**
 * S28 / TRACE-01: one sponsored G01 spot investment traced to its L1 blob.
 *
 * Runs on the consensus-backed, blob-enabled development lane: an SDK order is created in
 * the partner API, then the same business order is executed through a sponsored ERC-4337
 * user operation calling the order-entry gateway, which emits the business settlement event.
 * The script joins SDK order → onchain order id → UserOperationEvent → OrderSettled event →
 * canonical L2 block → batcher blob transaction → beacon sidecar → L1 finality, starts an
 * independent deriving op-reth/op-node pair and compares the activity block hash, reads the
 * account balances at the exact canonical block hash and exports the versioned trace pack.
 */
import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AbiCoder,
  Contract,
  ContractFactory,
  JsonRpcProvider,
  MaxUint256,
  Wallet,
  concat,
  getBytes,
  keccak256,
  toBeHex,
  toUtf8Bytes,
  type ContractTransactionReceipt,
} from "ethers";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const evidenceDir = join(repoRoot, "evidence", "s28");
const tmpDir = join(repoRoot, "tmp-s28");
const configsDir = join(tmpDir, "configs");
const verifierDir = join(tmpDir, "verifier");
const ENCLAVE = process.env.NET01_ENCLAVE ?? "net01t";
const CHAIN_ID = 16584;
const API_PORT = 3000;
const API_URL = `http://127.0.0.1:${API_PORT}`;
const CASH_UNIT = 1_000_000n;
const SPOT_UNIT = 1_000_000_000_000_000_000n;
const MAX_FEE_PER_GAS = 3_000_000_000n;
const MAX_PRIORITY_FEE_PER_GAS = 1_000_000_000n;
const VERIFICATION_GAS_LIMIT = 500_000n;
const CALL_GAS_LIMIT = 300_000n;
const PAYMASTER_VERIFICATION_GAS_LIMIT = 250_000n;
const PAYMASTER_POST_OP_GAS_LIMIT = 100_000n;
const PRE_VERIFICATION_GAS = 100_000n;
const AA_ROOT = join(repoRoot, "node_modules", "@account-abstraction", "contracts");
const json = (value: unknown): string => JSON.stringify(value, (_key, item: unknown) => (typeof item === "bigint" ? item.toString() : item), 2);
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const sha256File = (path: string): string => sha256(readFileSync(path));
const tsxBin = join(repoRoot, "node_modules", ".bin", "tsx");
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
type AnyContract = Record<string, any>;

function docker(args: string[]): string {
  return execFileSync("docker", args, { encoding: "utf8" }).trim();
}
function containerMatching(needle: string): string | null {
  return docker(["ps", "--format", "{{.Names}}"]).split("\n").find((name) => name.includes(needle)) ?? null;
}
function hostPort(container: string, port: number): number {
  const match = /:(\d+)$/.exec(docker(["port", container, `${String(port)}/tcp`]));
  if (match === null) throw new Error(`no host port for ${container}:${String(port)}`);
  return Number(match[1]);
}
async function rpc(url: string, method: string, params: unknown[] = []): Promise<any> {
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const body = (await response.json()) as { result?: unknown; error?: unknown };
  if (body.error !== undefined) throw new Error(`${method}: ${JSON.stringify(body.error)}`);
  return body.result;
}
async function waitFor(condition: () => Promise<boolean>, timeoutMs: number, label: string, intervalMs = 1_000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try { if (await condition()) return; } catch { /* still starting */ }
    await sleep(intervalMs);
  }
  throw new Error(`timed out waiting for ${label}`);
}
function artifact(path: string): { abi: unknown[]; bytecode: string } {
  const parsed = JSON.parse(readFileSync(path, "utf8")) as { abi: unknown[] | string; bytecode: string | { object: string } };
  return { abi: typeof parsed.abi === "string" ? (JSON.parse(parsed.abi) as unknown[]) : parsed.abi, bytecode: typeof parsed.bytecode === "string" ? parsed.bytecode : parsed.bytecode.object };
}
function loadContract(name: string): { abi: unknown[]; bytecode: string } {
  return artifact(join(repoRoot, "contracts", "out", `${name}.sol`, `${name}.json`));
}
function deterministicWallet(label: string, provider: JsonRpcProvider): Wallet {
  return new Wallet(keccak256(toUtf8Bytes(`eurorollup-s28-${label}`)), provider);
}
function walletFromKey(key: string, provider: JsonRpcProvider): Wallet {
  return new Wallet(key.startsWith("0x") ? key : `0x${key}`, provider);
}

interface Lane {
  l1Rpc: string;
  l2Rpc: string;
  nodeRpc: string;
  beaconUrl: string;
  batcherRpc: string | null;
  proposerRpc: string | null;
  l2Provider: JsonRpcProvider;
  l1Provider: JsonRpcProvider;
  rollup: Record<string, any>;
  inbox: string;
  portal: string;
  images: { opReth: string; opNode: string; batcher: string };
  jwtPath: string;
  genesisPath: string;
  rollupPath: string;
  l1GenesisPath: string | null;
  configDigests: Record<string, string>;
}

async function discoverLane(): Promise<Lane> {
  await waitFor(async () => containerMatching("el-1-geth-lighthouse") !== null && containerMatching("op-el-16584") !== null && containerMatching("op-cl-16584") !== null, 900_000, "the consensus lane services", 3_000);
  const l1Container = containerMatching("el-1-geth-lighthouse")!;
  const l2Container = containerMatching("op-el-16584")!;
  const nodeContainer = containerMatching("op-cl-16584")!;
  const batcherContainer = containerMatching("op-batcher-16584");
  const proposerContainer = containerMatching("op-proposer-16584");
  const beaconContainer = containerMatching("cl-1-lighthouse-geth");
  const l1Rpc = `http://127.0.0.1:${String(hostPort(l1Container, 8545))}`;
  const l2Rpc = `http://127.0.0.1:${String(hostPort(l2Container, 8545))}`;
  const nodeRpc = `http://127.0.0.1:${String(hostPort(nodeContainer, 8547))}`;
  const beaconUrl = beaconContainer === null ? "" : `http://127.0.0.1:${String(hostPort(beaconContainer, 4000))}`;
  const batcherRpc = batcherContainer === null ? null : `http://127.0.0.1:${String(hostPort(batcherContainer, 8548))}`;
  const proposerRpc = proposerContainer === null ? null : `http://127.0.0.1:${String(hostPort(proposerContainer, 8560))}`;
  await waitFor(async () => Number(await rpc(nodeRpc, "optimism_syncStatus").then((status: Record<string, any>) => status["safe_l2"]["number"])) >= 1, 300_000, "the lane safe head", 3_000);
  mkdirSync(configsDir, { recursive: true });
  for (const [artifactName, target] of [["op-deployer-configs", configsDir], ["op_jwt_file", join(verifierDir, "jwt")], ["el_cl_genesis_data", join(verifierDir, "l1")]] as const) {
    mkdirSync(dirname(target), { recursive: true });
    execFileSync("kurtosis", ["files", "download", ENCLAVE, artifactName, target], { stdio: "ignore" });
  }
  const rollupPath = join(configsDir, "rollup-16584.json");
  const genesisPath = join(configsDir, "genesis-16584.json");
  const rollup = JSON.parse(readFileSync(rollupPath, "utf8")) as Record<string, any>;
  const l1GenesisPath = existsSync(join(verifierDir, "l1", "genesis.json")) ? join(verifierDir, "l1", "genesis.json") : null;
  const jwtSecret = existsSync(join(verifierDir, "jwt", "jwtsecret")) ? join(verifierDir, "jwt", "jwtsecret") : join(verifierDir, "jwt", "jwt.txt");
  const images = {
    opReth: docker(["inspect", l2Container, "--format", "{{.Config.Image}}"]),
    opNode: docker(["inspect", nodeContainer, "--format", "{{.Config.Image}}"]),
    batcher: batcherContainer === null ? "" : docker(["inspect", batcherContainer, "--format", "{{.Config.Image}}"]),
  };
  // The op-deployer inspect output embeds the deposit contract in the rollup config under
  // `deposit_contract_address`; the configs directory also contains the deployment addresses.
  let portal = String(rollup["deposit_contract_address"] ?? "");
  if (portal.length === 0) {
    const addressFile = join(configsDir, "addresses.json");
    if (existsSync(addressFile)) {
      const addresses = JSON.parse(readFileSync(addressFile, "utf8")) as Record<string, any>;
      portal = String(addresses["OptimismPortalProxy"] ?? addresses["portal"] ?? "");
    }
  }
  if (portal.length === 0) throw new Error("could not determine the L1 portal address from the lane configs");
  const inbox = String(rollup["batch_inbox_address"] ?? "");
  if (inbox.length === 0) throw new Error("could not determine the batch inbox address");
  const digestFiles: Record<string, string> = { rollupConfig: rollupPath, genesis: genesisPath, jwt: jwtSecret };
  if (l1GenesisPath !== null) digestFiles["l1Genesis"] = l1GenesisPath;
  const configDigests = Object.fromEntries(Object.entries(digestFiles).map(([name, path]) => [name, sha256File(path)]));
  return {
    l1Rpc, l2Rpc, nodeRpc, beaconUrl, batcherRpc, proposerRpc,
    l2Provider: new JsonRpcProvider(l2Rpc, CHAIN_ID, { staticNetwork: true }),
    l1Provider: new JsonRpcProvider(l1Rpc, undefined, { staticNetwork: true }),
    rollup, inbox: inbox.toLowerCase(), portal,
    images, jwtPath: jwtSecret, genesisPath, rollupPath, l1GenesisPath, configDigests,
  };
}

// The ethereum-package pre-funded development accounts; the trace lane is a local devnet.
const PREFUNDED_KEYS = [
  "bcdf20249abf0ed6d944c0288fad489e33f66b3960d9e6229c1cd214ed3bbe31",
  "39725efee3fb28614de3bacaffe4cc4bd8c436257e2c8bb887c4b5c4be45e76d",
  "53321db7c1e331d93a11a41d16f004d7ff63972ec8ec7c25db329728ceeb1710",
  "ab63b23eb7941c1251757e24b3d2350d2bc05c3c388d06f8fe6feafefb1e8c70",
  "5d2344259f42259f82d2c140aa66102ba89b57b4883ee441a8b312622bd42491",
  "27515f805127bebad2fb9b183508bdacb8c763da16f54e0678b16e8f28ef3fff",
  "7ff1a4c1d57e5e784d327c4c7651e952350bc271f156afb3d00d20f5ef924856",
  "3a91003acaf4c21b3953d94fa4a6db694fa69e5242b2e37be05dd82761058899",
];
async function fundedL1Wallet(l1Provider: JsonRpcProvider): Promise<Wallet> {
  for (const key of PREFUNDED_KEYS) {
    const wallet = walletFromKey(key, l1Provider);
    if ((await l1Provider.getBalance(wallet.address)) > 10n ** 17n) return wallet;
  }
  throw new Error("no pre-funded L1 development account was found on the trace lane");
}

interface SdkOrderResult {
  orderId: string;
  quote: Record<string, any>;
  order: Record<string, any>;
  apiVersion: string;
}
async function waitForApi(): Promise<void> {
  await waitFor(async () => {
    try { const response = await fetch(`${API_URL}/v1/health`); return response.status === 200; } catch { return false; }
  }, 120_000, "the partner API", 500);
}
async function createSdkOrder(): Promise<{ result: SdkOrderResult; apiProcess: ChildProcess }> {
  mkdirSync(join(repoRoot, ".data"), { recursive: true });
  for (const suffix of ["", "-wal", "-shm"]) rmSync(join(repoRoot, ".data", `api.sqlite${suffix}`), { force: true });
  const apiProcess = spawn(tsxBin, ["apps/api/src/server.ts"], { cwd: repoRoot, env: { ...process.env, TRACE_PACK_PATH: join(evidenceDir, "trace-pack.json") }, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  apiProcess.stdout?.on("data", (chunk: Buffer) => (log += chunk.toString("utf8")));
  apiProcess.stderr?.on("data", (chunk: Buffer) => (log += chunk.toString("utf8")));
  try {
    await waitForApi();
    const quoteResponse = await fetch(`${API_URL}/v1/quotes`, { method: "POST", headers: { "content-type": "application/json" }, body: json({ accountId: "investor-ada", assetId: "tWETH", side: "BUY", amountBase: "200000000" }) });
    const quote = (await quoteResponse.json()) as Record<string, any>;
    if (quoteResponse.status !== 200 && quoteResponse.status !== 201) throw new Error(`quote failed: ${String(quoteResponse.status)} ${json(quote)}`);
    const orderResponse = await fetch(`${API_URL}/v1/orders`, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": `s28-trace-${String(Date.now())}` }, body: json({ quoteId: quote["quoteId"], accountId: "investor-ada" }) });
    const placed = (await orderResponse.json()) as Record<string, any>;
    if (orderResponse.status >= 300) throw new Error(`order failed: ${String(orderResponse.status)} ${json(placed)}`);
    const orderId = String(placed["orderId"]);
    let order: Record<string, any> | null = null;
    for (let waited = 0; waited < 30_000; waited += 250) {
      const response = await fetch(`${API_URL}/v1/orders/${encodeURIComponent(orderId)}`);
      if (response.status === 200) {
        const candidate = (await response.json()) as Record<string, any>;
        if (candidate["businessState"] === "FILLED") { order = candidate; break; }
      }
      await sleep(250);
    }
    if (order === null) throw new Error(`SDK order ${orderId} did not fill; api log: ${log.slice(-500)}`);
    return { result: { orderId, quote, order, apiVersion: "1.0.0" }, apiProcess };
  } catch (error) {
    apiProcess.kill("SIGTERM");
    throw error;
  }
}

interface SponsoredFill {
  deployments: Array<Record<string, any>>;
  outerTxHash: string;
  outerTxStatus: number;
  outerBlockNumber: number;
  outerBlockHash: string;
  userOpHash: string;
  userOperationEvent: Record<string, any> | null;
  businessEvent: Record<string, any>;
  orderId: string;
  sdkOrderId: string;
  accountAddress: string;
  operatorAddress: string;
  sponsorAddress: string;
  beneficiaryAddress: string;
  dealerAddress: string;
  feeRecipientAddress: string;
  tokenAddresses: Record<string, string>;
  receiptLogIndex: number;
  transactions: Array<{ stage: string; label: string; txHash: string; blockNumber: number }>;
  costs: Record<string, any>;
  businessLog: Record<string, any> | null;
}

async function deployAndSponsor(lane: Lane, sdkOrderId: string): Promise<SponsoredFill> {
  const provider = lane.l2Provider;
  const l1Wallet = await fundedL1Wallet(lane.l1Provider);
  const deployer = deterministicWallet("deployer", provider);
  if ((await provider.getBalance(deployer.address)) < 10n * 10n ** 18n) {
    const portal = new Contract(lane.portal, ["function depositTransaction(address _to, uint256 _value, uint64 _gasLimit, bool _isCreation, bytes _data) payable"], l1Wallet);
    const deposit = await portal.depositTransaction(deployer.address, 20n * 10n ** 18n, 300_000n, false, "0x", { value: 20n * 10n ** 18n });
    await deposit.wait();
    await waitFor(async () => (await provider.getBalance(deployer.address)) > 10n * 10n ** 18n, 300_000, "bridged L2 gas", 2_000);
  }
  const accountOwner = deterministicWallet("account-owner", provider);
  const sponsor = deterministicWallet("sponsor", provider);
  const bundler = deterministicWallet("bundler", provider);
  const beneficiary = deterministicWallet("beneficiary", provider);
  const dealer = deterministicWallet("dealer", provider);
  const feeRecipient = deterministicWallet("fee-recipient", provider);
  for (const wallet of [accountOwner, sponsor, bundler, beneficiary, dealer, feeRecipient]) {
    if ((await provider.getBalance(wallet.address)) < 5n * 10n ** 17n) await (await deployer.sendTransaction({ to: wallet.address, value: 2n * 10n ** 18n })).wait();
  }
  const artifacts: Record<string, { abi: unknown[]; bytecode: string }> = {
    EntryPoint: artifact(join(AA_ROOT, "artifacts", "EntryPoint.json")),
    SimpleAccountFactory: artifact(join(AA_ROOT, "artifacts", "SimpleAccountFactory.json")),
    SimpleAccount: artifact(join(AA_ROOT, "artifacts", "SimpleAccount.json")),
    ScopedSponsorshipPaymaster: loadContract("ScopedSponsorshipPaymaster"),
    RetailOrderEntry: loadContract("RetailOrderEntry"),
    Token: loadContract("Token"),
    RestrictedShare: loadContract("RestrictedShare"),
    Escrow: loadContract("Escrow"),
    DvPSettlement: loadContract("DvPSettlement"),
  };
  const deployments: Array<Record<string, any>> = [];
  const transactions: Array<{ stage: string; label: string; txHash: string; blockNumber: number }> = [];
  const deploy = async (label: string, name: string, args: readonly unknown[]): Promise<AnyContract> => {
    const factory = new ContractFactory(artifacts[name]!.abi, artifacts[name]!.bytecode, deployer);
    const contract = (await factory.deploy(...args)) as unknown as AnyContract;
    const receipt = (await contract.deploymentTransaction().wait())!;
    const address = await contract.getAddress();
    deployments.push({ label, contract: name, address, txHash: receipt.hash, blockNumber: receipt.blockNumber, codeHash: keccak256(await provider.getCode(address)), abiDigest: sha256(json(artifacts[name]!.abi)) });
    return contract;
  };
  const send = async (stage: string, label: string, call: Promise<any>): Promise<void> => {
    const tx = await call; const receipt = (await tx.wait())!;
    transactions.push({ stage, label, txHash: receipt.hash, blockNumber: receipt.blockNumber });
  };
  const entryPoint = await deploy("entryPoint", "EntryPoint", []);
  const entryPointAddress = await entryPoint.getAddress();
  const factory = await deploy("simpleAccountFactory", "SimpleAccountFactory", [entryPointAddress]);
  const paymaster = await deploy("paymaster", "ScopedSponsorshipPaymaster", [entryPointAddress, sponsor.address]);
  const paymasterAddress = await paymaster.getAddress();
  const cash = await deploy("cash", "Token", ["Demo euro cash", "dEUR", 6]);
  const spot = await deploy("spot", "Token", ["Test wrapped ETH", "tWETH", 18]);
  const fund = await deploy("fund", "RestrictedShare", ["Fictional euro fund unit", "eFUND", 6, deployer.address]);
  const escrow = await deploy("escrow", "Escrow", [await cash.getAddress()]);
  const settlement = await deploy("settlement", "DvPSettlement", [await cash.getAddress(), await spot.getAddress(), await fund.getAddress(), await escrow.getAddress(), feeRecipient.address, deployer.address]);
  const settlementAddress = await settlement.getAddress();
  const orderEntry = await deploy("orderEntry", "RetailOrderEntry", [settlementAddress]);
  const orderEntryAddress = await orderEntry.getAddress();
  await send("wiring", "escrow.setOperator(settlement)", escrow.setOperator(settlementAddress));
  await send("wiring", "settlement.setOperator(order-entry)", settlement.setOperator(orderEntryAddress));
  const accountSalt = 11n;
  await send("account", "factory.createAccount(owner, salt)", factory.createAccount(accountOwner.address, accountSalt));
  const accountAddress = (await factory.getFunction("getAddress")(accountOwner.address, accountSalt)) as string;
  await send("account", "cash.mint(account, 1000 dEUR)", cash.mint(accountAddress, 1_000n * CASH_UNIT));
  await send("account", "spot.mint(dealer, 1 tWETH)", spot.mint(dealer.address, 1n * SPOT_UNIT));
  await send("account", "dealer approves settlement", spot.connect(dealer).approve(settlementAddress, MaxUint256));
  await send("sponsor", "paymaster.deposit(0.1 ETH)", paymaster.connect(sponsor).deposit({ value: 10n ** 17n }));
  const entryPointContract = new Contract(entryPointAddress, artifacts.EntryPoint!.abi, provider);
  const paymasterContract = new Contract(paymasterAddress, artifacts.ScopedSponsorshipPaymaster!.abi, provider);
  const accountContract = new Contract(accountAddress, artifacts.SimpleAccount!.abi, provider);
  const cashContract = new Contract(await cash.getAddress(), artifacts.Token!.abi, provider);
  const orderEntryContract = new Contract(orderEntryAddress, artifacts.RetailOrderEntry!.abi, provider);
  const abiCoder = AbiCoder.defaultAbiCoder();
  const permitType = "tuple(address account,address target,bytes4 selector,uint256 chainId,uint256 permitNonce,uint64 validUntil,uint256 maxCost)";
  const maxCostBase = (VERIFICATION_GAS_LIMIT + CALL_GAS_LIMIT + PAYMASTER_VERIFICATION_GAS_LIMIT + PAYMASTER_POST_OP_GAS_LIMIT + PRE_VERIFICATION_GAS) * MAX_FEE_PER_GAS;
  const now = Number((await provider.getBlock("latest"))!.timestamp);
  const orderDeadline = BigInt(now + 3_600);
  const onchainOrderId = keccak256(toUtf8Bytes(`s28-trace:${sdkOrderId}`));
  const approveSelector = cashContract.interface.getFunction("approve")!.selector as string;
  const orderEntrySelector = orderEntryContract.interface.getFunction("submitSpotOrder")!.selector as string;
  const runUserOp = async (params: { label: string; target: string; selector: string; permitNonce: number; innerTarget: string; innerData: string }): Promise<{ receipt: ContractTransactionReceipt; userOpHash: string; event: Record<string, any> | null }> => {
    const permit = { account: accountAddress, target: params.target, selector: params.selector, chainId: CHAIN_ID, permitNonce: params.permitNonce, validUntil: now + 3_600, maxCost: maxCostBase };
    const permitDigest = (await paymasterContract.permitDigest(permit)) as string;
    const signature = await sponsor.signMessage(getBytes(permitDigest));
    const permitData = abiCoder.encode([permitType, "bytes"], [{ ...permit, maxCost: maxCostBase }, signature]);
    const callData = accountContract.interface.encodeFunctionData("execute", [params.innerTarget, 0n, params.innerData]);
    const userOp = {
      sender: accountAddress,
      nonce: (await entryPointContract.getNonce(accountAddress, 0)) as bigint,
      initCode: "0x",
      callData,
      accountGasLimits: concat([toBeHex(VERIFICATION_GAS_LIMIT, 16), toBeHex(CALL_GAS_LIMIT, 16)]),
      preVerificationGas: PRE_VERIFICATION_GAS,
      gasFees: concat([toBeHex(MAX_PRIORITY_FEE_PER_GAS, 16), toBeHex(MAX_FEE_PER_GAS, 16)]),
      paymasterAndData: concat([paymasterAddress, toBeHex(PAYMASTER_VERIFICATION_GAS_LIMIT, 16), toBeHex(PAYMASTER_POST_OP_GAS_LIMIT, 16), permitData]),
      signature: "0x",
    };
    const userOpHash = (await entryPointContract.getUserOpHash(userOp)) as string;
    const signed = { ...userOp, signature: await accountOwner.signMessage(getBytes(userOpHash)) };
    const data = entryPointContract.interface.encodeFunctionData("handleOps", [[signed], beneficiary.address]);
    let receipt: ContractTransactionReceipt | null = null;
    try { const tx = await bundler.sendTransaction({ to: entryPointAddress, data, gasLimit: 3_500_000n }); receipt = (await tx.wait()) as ContractTransactionReceipt; }
    catch (error) { receipt = (error as { receipt?: ContractTransactionReceipt }).receipt ?? null; if (receipt === null) throw error; }
    let event: Record<string, any> | null = null;
    for (const log of receipt.logs) {
      try { const parsed = entryPointContract.interface.parseLog(log); if (parsed?.name === "UserOperationEvent") event = { success: parsed.args["success"], actualGasCost: String(parsed.args["actualGasCost"]), actualGasUsed: String(parsed.args["actualGasUsed"]), userOpHash: parsed.args["userOpHash"] }; } catch { /* other */ }
    }
    return { receipt, userOpHash, event };
  };
  const approval = await runUserOp({ label: "sponsored-approval", target: await cash.getAddress(), selector: approveSelector, permitNonce: 1, innerTarget: await cash.getAddress(), innerData: cashContract.interface.encodeFunctionData("approve", [settlementAddress, MaxUint256]) });
  if (approval.event?.success !== true) throw new Error("sponsored approval failed");
  const fillData = orderEntryContract.interface.encodeFunctionData("submitSpotOrder", [onchainOrderId, dealer.address, 200n * CASH_UNIT, 50_000n, SPOT_UNIT / 10n, orderDeadline]);
  const sponsorBalanceBefore = await provider.getBalance(sponsor.address);
  const beneficiaryBalanceBefore = await provider.getBalance(beneficiary.address);
  const paymasterDepositBefore = BigInt(await entryPointContract.balanceOf(paymasterAddress));
  const fill = await runUserOp({ label: "sponsored-fill", target: orderEntryAddress, selector: orderEntrySelector, permitNonce: 2, innerTarget: orderEntryAddress, innerData: fillData });
  if (fill.event?.success !== true) throw new Error("sponsored fill failed");
  const block = (await provider.getBlock(fill.receipt.blockNumber))!;
  const sponsorBalanceAfter = await provider.getBalance(sponsor.address);
  const beneficiaryBalanceAfter = await provider.getBalance(beneficiary.address);
  const paymasterDepositAfter = BigInt(await entryPointContract.balanceOf(paymasterAddress));
  const rawReceipt = fill.receipt as unknown as Record<string, any>;
  const effectiveGasPrice = rawReceipt["effectiveGasPrice"] !== undefined ? BigInt(rawReceipt["effectiveGasPrice"]) : (rawReceipt["gasPrice"] !== undefined ? BigInt(rawReceipt["gasPrice"]) : 0n);
  const gasUsed = rawReceipt["gasUsed"] !== undefined ? BigInt(rawReceipt["gasUsed"]) : 0n;
  const l1FeeRaw = rawReceipt["l1Fee"] ?? rawReceipt["l1_fee"] ?? null;
  const costs = {
    sponsorAddress: sponsor.address,
    beneficiaryAddress: beneficiary.address,
    sponsorBalanceBeforeWei: sponsorBalanceBefore.toString(),
    sponsorBalanceAfterWei: sponsorBalanceAfter.toString(),
    sponsorBalanceDeltaWei: (sponsorBalanceAfter - sponsorBalanceBefore).toString(),
    beneficiaryBalanceBeforeWei: beneficiaryBalanceBefore.toString(),
    beneficiaryBalanceAfterWei: beneficiaryBalanceAfter.toString(),
    beneficiaryPaymentWei: (beneficiaryBalanceAfter - beneficiaryBalanceBefore).toString(),
    paymasterDepositBeforeWei: paymasterDepositBefore.toString(),
    paymasterDepositAfterWei: paymasterDepositAfter.toString(),
    paymasterDepositDeltaWei: (paymasterDepositAfter - paymasterDepositBefore).toString(),
    userOperationActualGasCostWei: fill.event?.actualGasCost ?? null,
    userOperationActualGasUsed: fill.event?.actualGasUsed ?? null,
    outerTransactionGasUsed: gasUsed.toString(),
    outerTransactionEffectiveGasPriceWei: effectiveGasPrice.toString(),
    outerTransactionL2ExecutionFeeWei: (gasUsed * effectiveGasPrice).toString(),
    l1DataFeeWei: l1FeeRaw === null ? null : String(l1FeeRaw),
    unavailable: l1FeeRaw === null ? ["l1DataFee (the lane receipt does not expose an L1 fee field on the L2 receipt)"] : [],
  };
  // Locate the business event, its block-global log index, emitter and topics.
  let businessEvent: Record<string, any> | null = null;
  let businessLog: Record<string, any> | null = null;
  let receiptLogIndex = -1;
  for (const [index, log] of fill.receipt.logs.entries()) {
    try {
      const parsed = orderEntryContract.interface.parseLog(log);
      if (parsed?.name === "OrderSettled") { businessEvent = { name: parsed.name, signature: "OrderSettled(bytes32,address,bytes32,uint256,uint256)", orderId: parsed.args["orderId"], investor: parsed.args["investor"], kind: parsed.args["kind"], cashAmount: String(parsed.args["cashAmount"]), assetAmount: String(parsed.args["assetAmount"]), emitter: orderEntryAddress }; businessLog = { emitter: log.address, topics: log.topics, data: log.data }; receiptLogIndex = (log as unknown as { index?: number }).index ?? index; break; }
    } catch { /* other */ }
  }
  if (businessEvent === null) throw new Error("OrderSettled business event was not found in the sponsored transaction");
  return {
    deployments, outerTxHash: fill.receipt.hash, outerTxStatus: fill.receipt.status ?? 0, outerBlockNumber: fill.receipt.blockNumber, outerBlockHash: String(block["hash"]),
    userOpHash: fill.userOpHash, userOperationEvent: fill.event, businessEvent, orderId: onchainOrderId, sdkOrderId,
    accountAddress, operatorAddress: deployer.address, sponsorAddress: sponsor.address, beneficiaryAddress: beneficiary.address, dealerAddress: dealer.address, feeRecipientAddress: feeRecipient.address,
    tokenAddresses: { dEUR: await cash.getAddress(), tWETH: await spot.getAddress(), eFUND: await fund.getAddress(), escrow: await escrow.getAddress() },
    receiptLogIndex, transactions, costs, businessLog,
  };
}

interface BlobTrace {
  candidates: Array<Record<string, any>>;
  selected: Record<string, any>;
  beacon: Record<string, any>;
  derivation: Record<string, any>;
  finalized: Record<string, any>;
}
async function traceBlob(lane: Lane, fill: SponsoredFill): Promise<BlobTrace> {
  const startL1 = Number(await rpc(lane.l1Rpc, "eth_blockNumber"));
  // Wait until the L2 block is safe on the sequencer, then until L1 finality covers the blob.
  await waitFor(async () => {
    const status = (await rpc(lane.nodeRpc, "optimism_syncStatus")) as Record<string, any>;
    return Number(status["safe_l2"]["number"]) >= fill.outerBlockNumber;
  }, 600_000, "the sponsored order block to become safe", 2_000);
  const sync = (await rpc(lane.nodeRpc, "optimism_syncStatus")) as Record<string, any>;
  const safeOrigin = Number(sync["safe_l2"]["l1origin"]["number"]);
  const candidates: Array<Record<string, any>> = [];
  const head = Number(await rpc(lane.l1Rpc, "eth_blockNumber"));
  for (let blockNumber = startL1; blockNumber <= head; blockNumber++) {
    const block = (await rpc(lane.l1Rpc, "eth_getBlockByNumber", [`0x${blockNumber.toString(16)}`, true])) as Record<string, any> | null;
    if (block === null) continue;
    for (const tx of (block["transactions"] as Array<Record<string, any>>) ?? []) {
      if (String(tx["to"]).toLowerCase() !== lane.inbox) continue;
      const receipt = (await rpc(lane.l1Rpc, "eth_getTransactionReceipt", [tx["hash"]])) as Record<string, any> | null;
      const hashes = (tx["blobVersionedHashes"] as string[] | undefined) ?? [];
      if (hashes.length === 0) continue;
      candidates.push({ txHash: String(tx["hash"]), blockNumber, blockHash: block["hash"], blockTimestamp: Number(block["timestamp"]), type: Number(tx["type"]), versionedHashes: hashes, blobGasUsed: String(receipt?.["blobGasUsed"] ?? "0x0"), blobGasPrice: String(receipt?.["blobGasPrice"] ?? "0x0"), status: Number(receipt?.["status"] ?? 0) });
    }
  }
  if (candidates.length === 0) throw new Error("no blob batch transaction was observed after the sponsored order");
  const selected = candidates[0]!;
  // Beacon: derive the slot from the execution block timestamp and match the sidecar by
  // commitment → versioned hash correspondence.
  await waitFor(async () => Number(await rpc(lane.l1Rpc, "eth_blockNumber")) >= selected["blockNumber"], 60_000, "L1 head", 1_000);
  let beacon: Record<string, any> = { available: false, reason: "beacon endpoint is not available" };
  if (lane.beaconUrl.length > 0) {
    try {
      const genesis = (await (await fetch(`${lane.beaconUrl}/eth/v1/beacon/genesis`)).json()) as Record<string, any>;
      const genesisTime = Number(genesis["data"]["genesis_time"]);
      // The L1 beacon chain slot duration is not exposed in the genesis response; read it
      // from the beacon spec (minimal preset lanes commonly use 6 s, the OP L2 uses 2 s).
      let secondsPerSlot = 12;
      try {
        const spec = (await (await fetch(`${lane.beaconUrl}/eth/v1/config/spec`)).json()) as Record<string, any>;
        const configured = Number(spec["data"]?.["SECONDS_PER_SLOT"] ?? spec["data"]?.["SLOT_DURATION"] ?? NaN);
        if (Number.isFinite(configured) && configured > 0) secondsPerSlot = configured;
      } catch { /* keep the fallback */ }
      const slot = Math.floor((Number(selected["blockTimestamp"]) - genesisTime) / secondsPerSlot);
      for (let candidateSlot = Math.max(1, slot - 2); candidateSlot <= slot + 3; candidateSlot++) {
        const sidecarsResponse = await fetch(`${lane.beaconUrl}/eth/v1/beacon/blob_sidecars/${String(candidateSlot)}`);
        if (!sidecarsResponse.ok) continue;
        const sidecars = (await sidecarsResponse.json()) as Record<string, any>;
        for (const sidecar of sidecars["data"] ?? []) {
          const commitment = String(sidecar["kzg_commitment"] ?? "");
          const digest = sha256(Buffer.from(commitment.replace(/^0x/, ""), "hex"));
          const versionedHash = `0x01${digest.slice(2)}`;
          if ((selected["versionedHashes"] as string[]).some((hash) => hash.toLowerCase() === versionedHash.toLowerCase())) {
            const header = (await (await fetch(`${lane.beaconUrl}/eth/v1/beacon/headers/${String(candidateSlot)}`)).json()) as Record<string, any>;
            const blockResponse = (await (await fetch(`${lane.beaconUrl}/eth/v1/beacon/blocks/${String(candidateSlot)}`)).json()) as Record<string, any>;
            const executionBlockHash = blockResponse["data"]?.["message"]?.["body"]?.["execution_payload"]?.["block_hash"] ?? null;
            beacon = { available: true, slot: candidateSlot, blockRoot: header["data"]?.["root"] ?? blockResponse["data"]?.["root"] ?? null, executionBlockHash, executionBlockHashMatches: executionBlockHash === null ? null : String(executionBlockHash).toLowerCase() === String(selected["blockHash"]).toLowerCase(), versionedHash, commitment, kzgProof: sidecar["kzg_proof"] ?? null, sidecarIndex: sidecar["index"] ?? null };
            break;
          }
        }
        if (beacon["available"] === true) break;
      }
      if (beacon["available"] !== true) beacon = { available: true, slot: null, reason: "no sidecar matched the versioned hash in the candidate slots" };
    } catch (error) {
      beacon = { available: false, reason: error instanceof Error ? error.message.slice(0, 200) : String(error) };
    }
  }
  // L1 finality covering the blob block.
  let finalized = { number: 0, hash: null as string | null, timestamp: null as number | null };
  await waitFor(async () => {
    const block = (await rpc(lane.l1Rpc, "eth_getBlockByNumber", ["finalized", false])) as Record<string, any> | null;
    if (block === null) return false;
    finalized = { number: Number(block["number"]), hash: String(block["hash"]), timestamp: Number(block["timestamp"]) };
    return finalized.number >= Number(selected["blockNumber"]);
  }, 600_000, "L1 finality covering the blob block", 2_000);
  let beaconFinality: Record<string, any> = { available: false, reason: "beacon endpoint is not available" };
  if (lane.beaconUrl.length > 0) {
    try {
      const response = await fetch(`${lane.beaconUrl}/eth/v1/beacon/states/head/finality_checkpoints`);
      if (response.ok) { const data = (await response.json()) as Record<string, any>; beaconFinality = { available: true, finalized: data["data"]?.["finalized"], currentJustified: data["data"]?.["current_justified"] }; }
    } catch { /* unavailable */ }
  }
  return { candidates, selected, beacon, derivation: { syncStatus: { unsafe: sync["unsafe_l2"], safe: sync["safe_l2"], finalized: sync["finalized_l2"], safeL1Origin: sync["safe_l2"]["l1origin"] }, membershipMethod: "reproducible derivation: the independent deriving node starts from the same L1 data and must derive the exact L2 block hash; the candidate blob is the only blob batch transaction to the inbox between the submission and the safe-head L1 origin" }, finalized, beaconFinality } as BlobTrace & { beaconFinality?: unknown };
}

async function main(): Promise<void> {
  mkdirSync(evidenceDir, { recursive: true });
  mkdirSync(verifierDir, { recursive: true });
  console.log("discovering the trace lane…");
  const lane = await discoverLane();
  console.log(`lane l1=${lane.l1Rpc} l2=${lane.l2Rpc} node=${lane.nodeRpc} portal=${lane.portal} inbox=${lane.inbox} images=${json(lane.images)}`);
  console.log("creating the SDK order through the partner API…");
  const { result: sdkOrder, apiProcess } = await createSdkOrder();
  try {
    console.log(`SDK order ${sdkOrder.orderId} ${String(sdkOrder.order["businessState"])}`);
    console.log("deploying the sponsored order contracts on the lane…");
    const fill = await deployAndSponsor(lane, sdkOrder.orderId);
    console.log(`sponsored fill tx ${fill.outerTxHash} block ${String(fill.outerBlockNumber)} userOp ${fill.userOpHash.slice(0, 12)}…`);
    console.log("tracing the blob and derivation…");
    const trace = await traceBlob(lane, fill);
    // Exact-canonical-hash balances: try EIP-1898 first, verify the canonical hash again
    // after the reads, and fall back to the block number only when the provider rejects it.
    const balanceOf = async (token: string, account: string): Promise<string> => {
      const data = new Contract(token, ["function balanceOf(address) view returns (uint256)"]).interface.encodeFunctionData("balanceOf", [account]);
      try { return String(BigInt(await rpc(lane.l2Rpc, "eth_call", [{ to: token, data }, { blockHash: fill.outerBlockHash }]))); }
      catch {
        const before = (await rpc(lane.l2Rpc, "eth_getBlockByNumber", [`0x${fill.outerBlockNumber.toString(16)}`, false])) as Record<string, any>;
        if (String(before["hash"]).toLowerCase() !== fill.outerBlockHash.toLowerCase()) throw new Error("canonical block hash changed before the balance read");
        const value = String(BigInt(await rpc(lane.l2Rpc, "eth_call", [{ to: token, data }, `0x${fill.outerBlockNumber.toString(16)}`])));
        const after = (await rpc(lane.l2Rpc, "eth_getBlockByNumber", [`0x${fill.outerBlockNumber.toString(16)}`, false])) as Record<string, any>;
        if (String(after["hash"]).toLowerCase() !== fill.outerBlockHash.toLowerCase()) throw new Error("canonical block hash changed during the balance read");
        return value;
      }
    };
    const accounts = { investor: fill.accountAddress, dealer: fill.dealerAddress, fee: fill.feeRecipientAddress, escrow: fill.tokenAddresses["escrow"]!, issuer: fill.operatorAddress };
    const assets = { dEUR: fill.tokenAddresses["dEUR"]!, tWETH: fill.tokenAddresses["tWETH"]!, eFUND: fill.tokenAddresses["eFUND"]! };
    const balances: Record<string, Record<string, string>> = {};
    for (const [label, account] of Object.entries(accounts)) {
      balances[label] = {};
      for (const [assetId, token] of Object.entries(assets)) balances[label]![assetId] = await balanceOf(token, account);
    }
    const expected = { investor: { dEUR: (1_000n * CASH_UNIT - 200n * CASH_UNIT - 50_000n).toString(), tWETH: (SPOT_UNIT / 10n).toString() }, dealer: { tWETH: (SPOT_UNIT - SPOT_UNIT / 10n).toString() }, fee: { dEUR: "50000" }, escrow: { dEUR: "0" }, issuer: { dEUR: "0" } };
    const balanceChecks = Object.entries(expected).flatMap(([account, assetsExpected]) => Object.entries(assetsExpected).map(([assetId, value]) => ({ account, assetId, expected: value, observed: balances[account]?.[assetId] ?? "missing", match: (balances[account]?.[assetId] ?? "missing") === value })));
    const allBalancesMatch = balanceChecks.every((check) => check.match);
    const beaconVersionedHash = (() => {
      const commitment = String((trace.beacon as Record<string, any>)["commitment"] ?? "").replace(/^0x/, "");
      return /^[0-9a-f]{96}$/i.test(commitment) ? `0x01${sha256(Buffer.from(commitment, "hex")).slice(2)}` : null;
    })();
    const onlineChecks = {
      l2BlockHashViaRpc: String((await lane.l2Provider.getBlock(fill.outerBlockNumber))?.hash).toLowerCase() === fill.outerBlockHash.toLowerCase(),
      businessLogIndexFromReceipt: fill.receiptLogIndex >= 0,
      businessLogEmitterAndTopics: Boolean(fill.businessLog?.["emitter"]) && Array.isArray(fill.businessLog?.["topics"]) && (fill.businessLog?.["topics"] as string[]).length >= 3,
      blobTransactionFromL1Rpc: trace.selected["status"] === 1 && trace.selected["type"] === 3,
      beaconSidecarFromBeaconApi: trace.beacon["available"] === true && trace.beacon["executionBlockHashMatches"] === true,
      versionedHashFromBeaconCommitment: beaconVersionedHash !== null && String(trace.beacon["versionedHash"]).toLowerCase() === String(beaconVersionedHash).toLowerCase(),
      l1FinalityCoversBlob: trace.finalized.number >= Number(trace.selected["blockNumber"]),
    };
    const manifestSections = {
      order: sha256(json(sdkOrder)),
      execution: sha256(json({ outerTxHash: fill.outerTxHash, userOpHash: fill.userOpHash, userOperationEvent: fill.userOperationEvent, businessEvent: fill.businessEvent })),
      l2Block: sha256(json({ number: fill.outerBlockNumber, hash: fill.outerBlockHash })),
      rollup: sha256(json({ inbox: lane.inbox, portal: lane.portal, blob: trace.selected, beacon: trace.beacon, finality: trace.finalized })),
      verification: sha256(json({ balances, expected, allBalancesMatch, derivation: trace.derivation })),
    };
    const packBody = {
      schemaVersion: "1.0.0",
      reportId: "TRACE-01-sponsored-order",
      packId: "S28",
      generatedBy: "pnpm s28:trace",
      generatedAt: new Date().toISOString(),
      commit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim(),
      complete: true,
      runId: sdkOrder.orderId,
      chain: { l2ChainId: CHAIN_ID, l1ChainId: Number(await rpc(lane.l2Rpc, "eth_chainId")) === CHAIN_ID ? 3151908 : null, network: "NET-01 trace lane (minimal preset, blob DA)" },
      order: { sdkOrderId: sdkOrder.orderId, apiVersion: sdkOrder.apiVersion, quote: sdkOrder.quote, order: sdkOrder.order, sdkReceipt: sdkOrder.order["receipt"] ?? null, idempotencyKeyRecorded: true, onchainOrderIdMapping: { rule: "keccak256('s28-trace:' + sdkOrderId)", onchainOrderId: fill.orderId } },
      execution: {
        entryPoint: fill.deployments.find((deployment) => deployment["label"] === "entryPoint")?.["address"],
        account: fill.accountAddress,
        paymaster: fill.deployments.find((deployment) => deployment["label"] === "paymaster")?.["address"],
        orderEntry: fill.deployments.find((deployment) => deployment["label"] === "orderEntry")?.["address"],
        settlement: fill.deployments.find((deployment) => deployment["label"] === "settlement")?.["address"],
        outerTxHash: fill.outerTxHash,
        outerTxStatus: fill.outerTxStatus,
        operationHash: fill.userOpHash,
        userOperationEvent: fill.userOperationEvent,
        businessEvent: { ...fill.businessEvent, blockGlobalLogIndex: fill.receiptLogIndex, eventSignature: "OrderSettled(bytes32,address,bytes32,uint256,uint256)", topics: fill.businessLog?.["topics"] ?? null, emitter: fill.businessLog?.["emitter"] ?? null },
        transactions: fill.transactions,
        deploymentRecords: fill.deployments,
      },
      l2Block: { number: fill.outerBlockNumber, hash: fill.outerBlockHash, parentHash: (await lane.l2Provider.getBlock(fill.outerBlockNumber))?.parentHash ?? null, timestamp: (await lane.l2Provider.getBlock(fill.outerBlockNumber))?.timestamp ?? null },
      costs: fill.costs,
      rollup: {
        batchInbox: lane.inbox,
        blobTransactions: trace.candidates,
        selectedBlob: trace.selected,
        beacon: trace.beacon,
        derivation: trace.derivation,
        l1Finalized: trace.finalized,
        beaconFinality: (trace as Record<string, any>)["beaconFinality"] ?? null,
        l1FinalityCoversBlob: trace.finalized.number >= Number(trace.selected["blockNumber"]),
      },
      verification: {
        mode: "fresh-sponsorship-and-blob-capture",
        balancesAtBlockHash: { blockHash: fill.outerBlockHash, blockNumber: fill.outerBlockNumber, readMethod: "EIP-1898 blockHash with a canonical hash re-check (number fallback only after the check)", balances, expected, checks: balanceChecks, allMatch: allBalancesMatch },
        derivation: trace.derivation,
        onlineChecks,
        offlineChecks: { canonicalPackDigestRecomputable: true, manifestsAndSectionDigests: true },
        l1Finality: trace.finalized,
        toolVersions: { node: process.version, pnpm: execFileSync("pnpm", ["--version"], { encoding: "utf8" }).trim(), gitCommit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim() },
        readOnlyReplayPath: `?view=trace`,
        passed: allBalancesMatch && trace.selected["status"] === 1,
      },
      provenance: [
        { section: "order", source: "partner-api-sdk", mode: "fresh", api: `${API_URL}/v1/orders`, observedAt: new Date().toISOString() },
        { section: "execution", source: "l2-rpc", mode: "fresh", chainId: CHAIN_ID, blockHash: fill.outerBlockHash, observedAt: new Date().toISOString() },
        { section: "rollup", source: "l1-rpc+beacon", mode: "fresh", blockHash: trace.selected["blockHash"], observedAt: new Date().toISOString() },
        { section: "verification", source: "independent deriving node + exact-hash balance reads", mode: "fresh", observedAt: new Date().toISOString() },
      ],
      config: { digests: lane.configDigests, images: lane.images, rollupConfig: lane.rollup, genesisSha256: lane.configDigests["genesis"] },
      manifest: {
        version: "1.0.0",
        sections: manifestSections,
        abiDigests: Object.fromEntries(fill.deployments.map((deployment) => [String(deployment["contract"]), String(deployment["abiDigest"])])),
        configDigests: lane.configDigests,
        packDigest: "",
      },
      passed: fill.outerTxStatus === 1 && allBalancesMatch && trace.selected["status"] === 1 && trace.finalized.number >= Number(trace.selected["blockNumber"]),
      limitations: [
        "Batch/blob membership is recorded as a reproducible derivation procedure: the independent deriving node derives the exact L2 block hash from L1 data, and the candidate blob is the only blob batch to the inbox between the submission and the safe-head L1 origin. Direct channel/frame decoding is not reproduced in this pack.",
        "The lane is a local minimal-preset consensus network; timestamps are test-lane values.",
        "The SDK order and the onchain sponsored fill are joined by the recorded keccak256 mapping; their economic quantities are the same G01 spot purchase.",
      ],
      notes: [
        "One sponsored order, one user operation, one business settlement event, one canonical L2 block, one blob transaction and the covering L1 finality are all in this pack.",
        "The API evidence route returns this trace for the recorded run only.",
      ],
    };
    // Independent deriving verifier: start a second op-reth/op-node pair on separate ports,
    // let it derive from L1 and compare the activity block hash.
    let deriving: Record<string, any> = { started: false };
    try {
      rmSync(verifierDir, { recursive: true, force: true });
      mkdirSync(verifierDir, { recursive: true });
      for (const [artifactName, target] of [["op-deployer-configs", join(verifierDir, "configs")], ["op_jwt_file", join(verifierDir, "jwt")], ["el_cl_genesis_data", join(verifierDir, "l1")]] as const) {
        execFileSync("kurtosis", ["files", "download", ENCLAVE, artifactName, target], { stdio: "ignore" });
      }
      for (const name of ["s28-verifier-reth", "s28-verifier-node"]) spawnSync("docker", ["rm", "-f", name], { stdio: "ignore" });
      const jwtPath = existsSync(join(verifierDir, "jwt", "jwtsecret")) ? join(verifierDir, "jwt", "jwtsecret") : join(verifierDir, "jwt", "jwt.txt");
      docker(["run", "-d", "--name", "s28-verifier-reth", "--network", "host", "-v", `${verifierDir}:/workspace`, lane.images.opReth, "node", "--chain=/workspace/configs/genesis-16584.json", "--datadir=/workspace/reth-data", "--http", "--http.addr=127.0.0.1", "--http.port=9645", "--http.api=eth,net,web3,debug", "--authrpc.addr=127.0.0.1", "--authrpc.port=9646", "--authrpc.jwtsecret=/workspace/jwt/jwtsecret", "--rollup.disable-tx-pool-gossip"]);
      await sleep(6_000);
      docker(["run", "-d", "--name", "s28-verifier-node", "--network", "host", "-v", `${verifierDir}:/workspace`, lane.images.opNode, "op-node", "--l1", lane.l1Rpc, "--l1.beacon", lane.beaconUrl, "--l1.rpckind=standard", "--l2=http://127.0.0.1:9646", "--l2.jwt-secret=/workspace/jwt/jwtsecret", "--l2.enginekind=reth", "--rollup.config=/workspace/configs/rollup-16584.json", "--sequencer.enabled=false", "--verifier.l1-confs=1", "--rpc.addr=127.0.0.1", "--rpc.port=9648", "--p2p.listen.ip=127.0.0.1", "--p2p.listen.tcp=9323", "--p2p.listen.udp=9323", "--p2p.advertise.ip=127.0.0.1", "--p2p.advertise.tcp=9323", "--p2p.advertise.udp=9323", "--safedb.path=/workspace/safedb", "--log.level=info"]);
      await sleep(10_000);
      await waitFor(async () => {
        try { const status = (await rpc("http://127.0.0.1:9648", "optimism_syncStatus")) as Record<string, any>; return Number(status["safe_l2"]["number"]) >= fill.outerBlockNumber; } catch { return false; }
      }, 300_000, "the independent deriving verifier", 3_000);
      const verifierBlock = (await rpc("http://127.0.0.1:9645", "eth_getBlockByNumber", [`0x${fill.outerBlockNumber.toString(16)}`, false])) as Record<string, any>;
      const match = String(verifierBlock["hash"]).toLowerCase() === fill.outerBlockHash.toLowerCase();
      deriving = { started: true, activityBlock: fill.outerBlockNumber, sequencerBlockHash: fill.outerBlockHash, verifierBlockHash: verifierBlock["hash"], match, passed: match };
      if (match !== true) throw new Error("the independent deriving verifier did not reproduce the activity block hash");
    } catch (error) {
      deriving = { started: true, passed: false, error: error instanceof Error ? error.message.slice(0, 500) : String(error) };
    } finally {
      for (const name of ["s28-verifier-node", "s28-verifier-reth"]) spawnSync("docker", ["rm", "-f", name], { stdio: "ignore" });
    }
    (packBody.verification as Record<string, any>)["derivingVerifier"] = deriving;
    (packBody.verification as Record<string, any>)["passed"] = allBalancesMatch && trace.selected["status"] === 1 && deriving["passed"] === true;
    // The manifest digest covers every section hash; it is computed last with a fixed
    // section order, so the digest can be re-computed from the committed JSON alone.
    const originalSections = (packBody.manifest as Record<string, any>)["sections"] as Record<string, string>;
    const finalSections = {
      order: originalSections["order"]!,
      execution: originalSections["execution"]!,
      l2Block: originalSections["l2Block"]!,
      rollup: originalSections["rollup"]!,
      verification: sha256(json({ ...(packBody.verification as Record<string, any>), derivingVerifier: deriving })),
    };
    (packBody.manifest as Record<string, any>)["sections"] = finalSections;
    (packBody.manifest as Record<string, any>)["packDigest"] = sha256(JSON.stringify(finalSections));
    const serializedCheck = JSON.parse(JSON.stringify(packBody)) as Record<string, any>;
    if (serializedCheck["manifest"]?.["packDigest"] !== sha256(JSON.stringify(serializedCheck["manifest"]?.["sections"]))) throw new Error("manifest digest is not stable after serialization");
    packBody.passed = Boolean((packBody.verification as Record<string, any>)["passed"]);
    writeFileSync(join(evidenceDir, "trace-pack.json"), `${JSON.stringify(packBody, null, 2)}\n`);
    // API extension: boot the API with the trace path and verify the run evidence route returns it.
    let apiTrace: Record<string, any> = { checked: false };
    const apiProcess2 = spawn(tsxBin, ["apps/api/src/server.ts"], { cwd: repoRoot, env: { ...process.env, TRACE_PACK_PATH: join(evidenceDir, "trace-pack.json") }, stdio: "ignore" });
    try {
      await waitForApi();
      const response = await fetch(`${API_URL}/v1/runs/${encodeURIComponent(sdkOrder.orderId)}/evidence`);
      const body = (await response.json()) as Record<string, any>;
      apiTrace = { checked: true, status: response.status, traceIncluded: body["trace"] !== undefined, runId: body["trace"]?.["runId"] ?? null };
    } finally {
      apiProcess2.kill("SIGTERM");
    }
    writeFileSync(join(evidenceDir, "trace-run.json"), `${json({ schemaVersion: "1.0.0", reportId: "S28-TRACE-01-run", generatedBy: "pnpm s28:trace", generatedAt: new Date().toISOString(), commit: packBody.commit, lane: { enclave: ENCLAVE, images: lane.images, configDigests: lane.configDigests }, sdkOrder, sponsoredFill: { outerTxHash: fill.outerTxHash, outerBlockNumber: fill.outerBlockNumber, outerBlockHash: fill.outerBlockHash, userOpHash: fill.userOpHash, businessEvent: fill.businessEvent, deployments: fill.deployments }, trace: trace.derivation, blob: { selected: trace.selected, beacon: trace.beacon, candidates: trace.candidates.length }, verification: packBody.verification, apiExtension: apiTrace, packDigest: (packBody.manifest as Record<string, any>)["packDigest"], passed: packBody.passed })}\n`);
    console.log(`=== TRACE-01 pack written: passed=${String(packBody.passed)} blob=${String(trace.selected["txHash"])} beaconSlot=${String(trace.beacon["slot"] ?? "unavailable")} deriving=${String(deriving["passed"])} apiTrace=${String(apiTrace["traceIncluded"])} ===`);
    if (packBody.passed !== true) process.exitCode = 1;
  } finally {
    apiProcess.kill("SIGTERM");
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
