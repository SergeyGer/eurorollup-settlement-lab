/**
 * Offline verification of the S26 / UI-01 inline comparison evidence summary record.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (path: string): Record<string, any> => JSON.parse(readFileSync(join(repoRoot, path), "utf8")) as Record<string, any>;
const failures: string[] = [];
function check(condition: boolean, message: string): void { if (!condition) failures.push(message); }
const REQUIRED_CHECKS = ["summary-open", "comparison-id", "affected-order", "both-quantities", "verification", "source", "download-json", "keyboard", "order-selection", "phone-390"];

function main(): void {
  const evidence = readJson("evidence/s26/policy-evidence.json");
  check(evidence["schemaVersion"] === "1.0.0", "the evidence schema version is recorded");
  check(evidence["reportId"] === "S26-UI-01-policy-evidence-summary", "the report id is recorded");
  check(/^[0-9a-f]{40}$/.test(String(evidence["commit"])), "the tested source commit is recorded");
  check(/^[0-9a-f]{64}$/.test(String(evidence["comparisonId"])), "the deterministic comparison identifier is recorded");
  check(evidence["scenario"]["fixture"] === "P01" && evidence["scenario"]["referenceAffectedOrder"] === "P01-F-1530", "the reference P01 scenario and affected order are recorded");
  const summary = evidence["summary"] as Record<string, any>;
  check(summary["affectedOrder"] === "P01-F-1530", "the summary selects F-1530 on the reference run");
  check(summary["baseline"]["dealingDate"] === "2026-11-20" && summary["baseline"]["unitsBase"] === "3.125000", "the baseline quantity is recorded");
  check(summary["candidate"]["dealingDate"] === "2026-11-23" && summary["candidate"]["unitsBase"] === "3.000000", "the candidate quantity is recorded");
  check(summary["verification"] === "VERIFIED", "the summary displays the verified result");
  check(summary["download"]["order"]["orderId"] === "P01-F-1530" && summary["download"]["verification"] === "VERIFIED", "the download exports the focused order and verification");
  const checks = evidence["checks"] as Array<Record<string, any>>;
  check(checks.length === REQUIRED_CHECKS.length, "every UI-01 check is recorded");
  const ids = new Set(checks.map((entry) => entry["id"]));
  for (const id of REQUIRED_CHECKS) check(ids.has(id), `the ${id} check is present`);
  for (const entry of checks) {
    check(entry["passed"] === true, `check ${String(entry["id"])} passed`);
    check(String(entry["observed"]).length > 0, `check ${String(entry["id"])} records an observation`);
  }
  const screenshots = evidence["screenshots"] as Array<Record<string, any>>;
  check(screenshots.length >= 2, "desktop and phone screenshots are recorded");
  for (const screenshot of screenshots) {
    const path = join(repoRoot, String(screenshot["name"]));
    check(existsSync(path), `screenshot ${String(screenshot["name"])} exists`);
    if (existsSync(path)) check(createHash("sha256").update(readFileSync(path)).digest("hex") === screenshot["sha256"], `screenshot ${String(screenshot["name"])} digest matches`);
  }
  check(screenshots.some((entry) => String(entry["name"]).includes("phone")), "the 390 px screenshot is recorded");
  check(evidence["passed"] === true, "the UI-01 evidence records a pass");
  check((evidence["limitations"] as unknown[]).length >= 2, "limitations are recorded");
  if (failures.length > 0) {
    console.error("S26 inline evidence verification failed:");
    failures.forEach((failure) => console.error(`- ${failure}`));
    process.exit(1);
  }
  console.log(`UI-01 verified: summary ${String(evidence["comparisonId"]).slice(0, 12)}…, F-1530 3.125000 → 3.000000, VERIFIED, ${String(checks.length)} checks, keyboard + 390 px and download evidence recorded.`);
}

main();
