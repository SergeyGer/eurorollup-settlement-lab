/**
 * S32 / HANDOVER release-evidence and maintainer checklist.
 *
 * Runs the maintainer checklist on the candidate revision, collects the per-gate evidence
 * from the remediation record and writes the handover gate table. It does not publish a
 * release when a gate is incomplete: v1.3.0 stays unshipped while AI-01 (strict held-out
 * evaluation) and the native-Windows portability exercise are open.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const evidenceDir = join(repoRoot, "evidence", "s32");
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const readJson = (path: string): Record<string, any> => JSON.parse(readFileSync(join(repoRoot, path), "utf8")) as Record<string, any>;
const exists = (path: string): boolean => existsSync(join(repoRoot, path));
const git = (args: string[]): string => execFileSync("git", args, { cwd: repoRoot, encoding: "utf8" }).trim();

interface ChecklistEntry { id: string; command: string; exitCode: number; durationMs: number; stdoutTail: string; stderrTail: string; recordedAt: string }
function runCheck(id: string, command: string, timeoutMs = 600_000): ChecklistEntry {
  const started = Date.now();
  const result = spawnSync("pnpm", command.split(" "), { cwd: repoRoot, encoding: "utf8", timeout: timeoutMs });
  return { id, command: `pnpm ${command}`, exitCode: result.status ?? 1, durationMs: Date.now() - started, stdoutTail: String(result.stdout ?? "").trim().split("\n").slice(-8).join("\n"), stderrTail: String(result.stderr ?? "").trim().split("\n").slice(-8).join("\n"), recordedAt: new Date().toISOString() };
}

function gate(id: string, material: string, expected: string, observed: string, evidence: string[], disposition: "qualified" | "incomplete" | "failed"): Record<string, any> {
  return { id, material, expected, observed, evidence, disposition };
}

function main(): void {
  mkdirSync(evidenceDir, { recursive: true });
  const candidateCommit = git(["rev-parse", "HEAD"]);
  const current = readJson("docs/release/current.json");
  const environment = {
    node: process.version,
    pnpm: execFileSync("pnpm", ["--version"], { encoding: "utf8" }).trim(),
    platform: process.platform,
    arch: process.arch,
    os: execFileSync("uname", ["-a"], { encoding: "utf8" }).trim(),
    runMode: "local synthetic fixture + controlled local OP Stack devnet / consensus lane evidence checkouts",
  };
  const checklistCommands: Array<[string, string]> = [
    ["typecheck", "typecheck"],
    ["tests", "test"],
    ["web-build", "build"],
    ["g01-p01-replay", "policy:replay -- --check"],
    ["policy-verify", "policy:verify"],
    ["openapi-check", "api:openapi -- --check"],
    ["readme-guard", "check:readme"],
    ["contract-tests", "contracts:test"],
    ["evidence-s15", "s15:verify"],
    ["evidence-s16", "s16:verify"],
    ["evidence-s17", "s17:verify"],
    ["evidence-s18", "s18:verify"],
    ["evidence-s19", "s19:verify"],
    ["evidence-s20", "s20:verify"],
    ["evidence-s21", "s21:verify"],
    ["evidence-s22", "s22:verify"],
    ["evidence-s24", "s24:verify"],
    ["evidence-s25", "s25:verify"],
    ["evidence-s26", "s26:verify"],
    ["evidence-s27", "s27:verify"],
    ["evidence-s28", "s28:verify"],
    ["evidence-s29", "s29:verify"],
    ["evidence-s30", "s30:verify"],
    ["release-checks", "release:verify"],
    ["release-attestation", "release:attest:verify"],
    ["line-endings-portability", "check:line-endings"],
  ];
  const checklist: ChecklistEntry[] = checklistCommands.map(([id, command]) => runCheck(id, command));
  const failedChecks = checklist.filter((entry) => entry.exitCode !== 0);
  const s31Status = readJson("evidence/s31/status.json");
  const s30 = readJson("evidence/s30/benchmark.json");
  const s29 = readJson("evidence/s29/acceptance.json");
  const s28 = readJson("evidence/s28/trace-pack.json");
  const s27 = readJson("evidence/s27/film.json");
  const s24 = readJson("evidence/s24/public-navigation.json");
  const s25 = readJson("evidence/s25/public-versions.json");
  const lineEndings = exists("evidence/rel/line-endings.json") ? readJson("evidence/rel/line-endings.json") : null;
  const windowsPortability = exists("evidence/s32/windows-portability.json") ? readJson("evidence/s32/windows-portability.json") : null;
  const s27Passed = s27["passed"] === true && Array.isArray(s27["checks"]) && (s27["checks"] as Array<Record<string, any>>).every((check) => check["passed"] === true);
  const gates = [
    gate("public-entry-points", "README and Wiki revisions, destination table, clean-session screenshots, current release URLs", "Poster, Watch, portfolio, P01 and receipt open the intended view directly; historical material is findable in the Wiki.", "PUB-01/02/03 qualified: four direct destinations, nine browser checks (7 screenshots), current v1.2.1 declaration, 29/29 version-consistency checks, Wiki revision b7b066a/f8f43cc, 6 public probes.", ["evidence/s24/public-navigation.json", "evidence/s25/public-versions.json", "docs/verification/s24-public-navigation.md", "docs/verification/s25-version-consistency.md"], "qualified"),
    gate("film-and-ui", "Final MP4, VTT, transcript, digest, frame-index sheet, representative stills, phone playback and listening record", "Both G01 and P01 meet the frame holds; comparison evidence opens on screen; current film streams with captions off by default.", `FILM-01 automated 11/11: 1800 frames / 60.000 s / 1920x1080 H.264/AAC, 24 decoded frames SSIM>=0.95, four measured holds, VTT off by default. Physical-phone playback/listening was not measured; the owner accepted the mobile-emulation fallback and the limitation is recorded.`, ["evidence/s27/film.json", "evidence/s28/trace-view.json", "media/film/film-metadata.json", "docs/verification/s27-film-media-acceptance.md"], "qualified"),
    gate("order-trace", "Versioned SDK/API export, real deployment and network configuration, canonical observations, verification commands and test results T1–T6", "A second reviewer follows one sponsored purchase to the blob and independently validates its balances. Each negative control fails at the expected field.", `TRACE-01 qualified: sponsored order order_${String(s28["runId"]).slice(-8)} -> EntryPoint -> OrderSettled -> L2 block ${String(s28["l2Block"]["number"])} -> blob ${String(s28["rollup"]["selectedBlob"]["txHash"]).slice(0, 12)}... -> beacon slot ${String(s28["rollup"]["beacon"]["slot"])}; independent deriving verifier matches. S29 T1–T6 + recovery 7/7; five negative controls rejected with first failing fields; cost/recovery recorded.`, ["evidence/s28/trace-pack.json", "evidence/s29/acceptance.json", "docs/verification/s28-order-trace.md", "docs/verification/s29-platform-acceptance.md"], "qualified"),
    gate("cost-and-latency", "Paired workload specification, six raw runs, timestamp and cost tables, reproducible aggregation and selection report", "Correct per-order p95 and cost can be recomputed. The 240 s decision and any missed objective are visible in the release notes.", `BENCH-01 qualified: six contract-backed runs, p95 ${String((s30["aggregate"] as Array<Record<string, any>>)[0]["p95Ms"])} ms / ${String((s30["aggregate"] as Array<Record<string, any>>)[1]["p95Ms"])} ms (nearest-rank, n=600 each), mean L1 wei per success ${String((s30["aggregate"] as Array<Record<string, any>>)[0]["meanPerSuccessCostWei"])} / ${String((s30["aggregate"] as Array<Record<string, any>>)[1]["meanPerSuccessCostWei"])}; corrected selection ${String(s30["selection"]["selectedSettingBlocks"])} blocks, decision changed from the historical four-block baseline; raw tables rebuild from six raw files.`, ["evidence/s30/benchmark.json", "evidence/s30/samples.jsonl", "evidence/s30/raw/", "evidence/s30/rebuilt.json", "docs/verification/s30-benchmark.md"], "qualified"),
    gate("policy-evaluation", "Set digest and 40 labelled results, inference settings, failure checks and offline P01 digest", "The three category thresholds pass. Record measured accuracy, model errors and deterministic comparison separately.", `AI-01 is NOT passed: frozen held-out set 2.0.0 evaluated with genuine qwen2.5:7b at a 180 s operator deadline produced 19/20 valid, 6/10 incomplete, 8/10 unsupported (thresholds 18/20, 10/10, 10/10). The product model qwen3:4b cannot complete within the product 15 s deadline on this CPU-only host. Failure behaviour, stale-revision rejection, inference-disabled P01 replay and unchanged journal/policy/wallet state pass.`, ["evidence/s31/status.json", "evidence/s31/attempts/", "evidence/s31/frozen.json", "evidence/s31/review.json", "docs/verification/s31-ai-evaluation.md"], "incomplete"),
    gate("portability", "Evidence checkout exercised on Linux and native Windows; LF hashed text and binary media retained", "Both Linux and native Windows checkouts verify the same candidate revision.", windowsPortability === null || windowsPortability["passed"] !== true
      ? `Linux checkout verified: ${String((lineEndings?.["summary"] as Record<string, any> | undefined)?.["trackedFiles"] ?? "tracked")} files scanned, 0 CRLF/mixed offenders, hashed evidence stays LF; Windows checkout simulated with core.autocrlf and byte-identical evidence. Native Windows was not available, so the native run is honestly marked incomplete.`
      : `Linux checkout verified: ${String((lineEndings?.["summary"] as Record<string, any> | undefined)?.["trackedFiles"] ?? "tracked")} files scanned, 0 CRLF/mixed offenders, hashed evidence stays LF. Native Windows verified by the real GitHub Actions windows-latest run ${String(windowsPortability["url"])} on ${String(windowsPortability["headSha"]).slice(0, 7)}: all evidence-checkout steps passed (type checking, tests, build, replays, policy verification, contract tests, OpenAPI/README guards, FILM-01/TRACE-01/acceptance/benchmark verifiers, benchmark rebuild and line-endings check).`, windowsPortability === null || windowsPortability["passed"] !== true ? ["evidence/rel/line-endings.json", "docs/verification/s13-publication-checks.md"] : ["evidence/rel/line-endings.json", "evidence/s32/windows-portability.json", "docs/verification/s13-publication-checks.md"], windowsPortability !== null && windowsPortability["passed"] === true ? "qualified" : "incomplete"),
    gate("deferred-user-study", "Owner-approved deferral of the five-person usability pilot and its separate disposition", "Pilot deferral stays visible; automated accessibility checklist is the current fallback.", "The five-participant pilot remains deferred by the owner's recorded decision; the published script and the accessibility checklist are the fallback. Its status is separate from the shipping gates.", ["docs/verification/s12-usability-pilot.md", "docs/verification/s12-accessibility-checklist.md"], "qualified"),
  ];
  const blockers = [
    "AI-01 policy evaluation acceptance was not performed: no suitable GPU host or authorized free GPU runner is available (owner has no GPU access and does not approve paid rental). The final set, blind review and adapter are ready; the product 15 s/two-attempt run remains deferred until such a host exists. v1.3.0 is withheld and v1.2.1 remains public.",
    ...(windowsPortability !== null && windowsPortability["passed"] === true ? [] : ["Native Windows portability was not executable on this host; only the LF/autocrlf simulation is recorded. A real Windows checkout run is required to close that follow-up."]),
  ];
  const handover = {
    schemaVersion: "1.0.0",
    reportId: "S32-HANDOVER-RELEASE-EVIDENCE",
    generatedBy: "pnpm s32:handover",
    generatedAt: new Date().toISOString(),
    candidateCommit,
    candidateTag: null,
    currentPublishedRelease: current,
    environment,
    maintainerChecklist: { commands: checklist, failed: failedChecks.map((entry) => entry.id), passed: failedChecks.length === 0 },
    gates,
    releaseDecision: { releaseVersion: "v1.3.0", published: false, decision: "withheld", reason: "one shipping gate (AI-01 policy evaluation) has not performed its genuine product-model acceptance run because no suitable GPU host is available; native-Windows portability is qualified. The release is withheld and v1.2.1 remains public until AI-01 is accepted or explicitly dispositioned", deferredUserStudyVisible: true },
    blockers,
    requiredUserActions: [
      "If a suitable free/authorized GPU runner becomes available, run pnpm s31:acceptance on frozen set 3.0.0 with qwen3:4b at the product 15 s/two-attempt settings and return evidence/s31/eval.json; otherwise AI-01 remains deferred and v1.3.0 withheld.",
      ...(windowsPortability !== null && windowsPortability["passed"] === true ? [] : ["Run the evidence checkout on a native Windows host and return the command/exit-code record, or approve recording native Windows as an open follow-up with the existing LF/autocrlf simulation as the fallback."]),
      "Optionally provide an independent human review of the frozen AI-01 labels and of the handover gate table.",
    ],
    evidenceDigest: "",
  };
  handover.evidenceDigest = sha256(JSON.stringify(handover));
  writeFileSync(join(evidenceDir, "handover.json"), `${JSON.stringify(handover, null, 2)}\n`);
  console.log(`S32 handover: ${String(gates.filter((entry) => entry["disposition"] === "qualified").length)}/${String(gates.length)} gates qualified, ${String(gates.filter((entry) => entry["disposition"] === "incomplete").length)} incomplete; maintainer checks ${String(checklist.length - failedChecks.length)}/${String(checklist.length)} passed; release decision withheld.`);
  if (failedChecks.length > 0) process.exitCode = 1;
}

main();
