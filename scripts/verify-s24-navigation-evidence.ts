/**
 * Offline verification of the S24 / PUB-02 public navigation evidence.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv from "ajv";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (path: string): Record<string, any> => JSON.parse(readFileSync(join(repoRoot, path), "utf8")) as Record<string, any>;
const failures: string[] = [];
function check(condition: boolean, message: string): void {
  if (!condition) failures.push(message);
}
const REQUIRED_CHECKS = ["film-view", "portfolio-seeded", "policy-p01", "receipt-spot", "receipt-switch", "history-back", "phone-390", "console-errors", "external-revisions"];
const REQUIRED_ACTIONS = ["Watch film", "Try G01 portfolio", "Run P01 cutoff experiment", "Verify a receipt"];

function main(): void {
  const evidence = readJson("evidence/s24/public-navigation.json");
  check(evidence["schemaVersion"] === "1.0.0", "the evidence schema version is recorded");
  check(evidence["reportId"] === "S24-PUB-02-public-navigation", "the report id is recorded");
  check(/^[0-9a-f]{40}$/.test(String(evidence["commit"])), "the tested source commit is recorded");
  check(String(evidence["publicReplayUrl"]).startsWith("https://sergeyger.github.io/"), "the public replay URL is recorded");
  check(String(evidence["wikiRevision"]).length >= 7, "the tested Wiki revision is recorded");
  const destinations = evidence["destinations"] as Array<Record<string, any>>;
  for (const action of REQUIRED_ACTIONS) {
    const destination = destinations.find((entry) => entry["action"] === action);
    check(destination !== undefined, `the destination for "${action}" is recorded`);
    if (destination !== undefined) {
      check(String(destination["url"]).includes("view="), `"${action}" links to an addressable view`);
      check(String(destination["url"]).startsWith("http"), `"${action}" has an absolute URL`);
    }
  }
  const checks = evidence["checks"] as Array<Record<string, any>>;
  const ids = new Set(checks.map((entry) => entry["id"]));
  for (const id of REQUIRED_CHECKS) check(ids.has(id), `the ${id} check is present`);
  for (const entry of checks) {
    check(entry["passed"] === true, `check ${String(entry["id"])} passed`);
    check(String(entry["observed"]).length > 0, `check ${String(entry["id"])} records an observation`);
  }
  const screenshots = evidence["screenshots"] as Array<Record<string, any>>;
  check(screenshots.length >= 7, "the desktop, phone and public-surface screenshots are recorded");
  for (const screenshot of screenshots) {
    const path = join(repoRoot, String(screenshot["name"]));
    check(existsSync(path), `screenshot ${String(screenshot["name"])} exists`);
    if (existsSync(path)) {
      check(createHash("sha256").update(readFileSync(path)).digest("hex") === screenshot["sha256"], `screenshot ${String(screenshot["name"])} digest matches`);
      check(Number(screenshot["bytes"]) > 0, `screenshot ${String(screenshot["name"])} is non-empty`);
    }
  }
  check(screenshots.some((entry) => String(entry["name"]).includes("readme-first-screen")), "the reviewed README first screen is captured");
  check(screenshots.some((entry) => String(entry["name"]).includes("wiki-release-film")), "the tested Wiki film page is captured");
  check(screenshots.some((entry) => String(entry["name"]).includes("phone")), "the phone-width screenshot is captured");
  check(evidence["passed"] === true, "the PUB-02 evidence records a pass");
  check((evidence["limitations"] as unknown[]).length >= 2, "limitations are recorded");
  if (failures.length > 0) {
    console.error("S24 public navigation verification failed:");
    failures.forEach((failure) => console.error(`- ${failure}`));
    process.exit(1);
  }
  console.log(`PUB-02 verified: ${String(destinations.length)} direct destinations, ${String(checks.length)} browser checks passed, ${String(screenshots.length)} screenshots with matching digests, Wiki revision ${String(evidence["wikiRevision"])}.`);
}

main();
