/**
 * Offline verification of the S25 / PUB-03 version-consistency record.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (path: string): Record<string, any> => JSON.parse(readFileSync(join(repoRoot, path), "utf8")) as Record<string, any>;
const failures: string[] = [];
function check(condition: boolean, message: string): void { if (!condition) failures.push(message); }

function main(): void {
  const current = readJson("docs/release/current.json");
  const evidence = readJson("evidence/s25/public-versions.json");
  check(evidence["schemaVersion"] === "1.0.0", "the evidence schema version is recorded");
  check(evidence["reportId"] === "S25-PUB-03-public-version-consistency", "the report id is recorded");
  check(/^v[0-9]+\.[0-9]+\.[0-9]+$/.test(String(evidence["current"]["tag"])), "the recorded current tag is a semantic release tag");
  check(String(current["tag"]).localeCompare(String(evidence["current"]["tag"]), undefined, { numeric: true }) >= 0, "the declared release is the recorded snapshot or a later release");
  check(String(evidence["current"]["releaseUrl"]).includes(String(evidence["current"]["tag"])), "the recorded release URL belongs to the recorded tag");
  const checks = evidence["checks"] as Array<Record<string, any>>;
  check(checks.length >= 29, "every consistency check is recorded");
  for (const entry of checks) check(entry["passed"] === true, `check ${String(entry["id"])} passed: ${String(entry["observed"])}`);
  const ids = new Set(checks.map((entry) => entry["id"]));
  for (const id of ["current-reference", "media-reference", "readme-current-tag", "readme-stale-media", "readme-entry-points", "web-player-current", "wiki-Release-Film-first-media"]) {
    check(ids.has(id), `the ${id} check is present`);
  }
  const wiki = evidence["wiki"] as Record<string, any>;
  check(["git-clone", "raw-fallback"].includes(String(wiki["method"])), "the Wiki source method is recorded");
  check(/^[0-9a-f]{40}$/.test(String(wiki["revision"])), "the tested Wiki revision is recorded");
  check((wiki["pages"] as unknown[]).length >= 6, "all aligned Wiki pages are recorded");
  const pages = evidence["wikiPages"] as Array<Record<string, any>>;
  for (const page of pages) {
    check(page["reachable"] === true, `Wiki page ${String(page["page"])} was readable`);
    check((page["staleMediaLinks"] as unknown[]).length === 0, `Wiki page ${String(page["page"])} has no stale media links`);
    check(page["tagMentioned"] === true, `Wiki page ${String(page["page"])} names the current release`);
  }
  const probes = evidence["probes"] as Array<Record<string, any>>;
  check(probes.length >= 6, "the public release page, media, player and replay were probed");
  for (const probe of probes) check(probe["ok"] === true, `public probe ${String(probe["url"])} resolved`);
  check(evidence["passed"] === true, "the PUB-03 evidence records a pass");
  if (failures.length > 0) {
    console.error("S25 version-consistency verification failed:");
    failures.forEach((failure) => console.error(`- ${failure}`));
    process.exit(1);
  }
  console.log(`PUB-03 verified: current ${String(evidence["current"]["tag"])}, ${String(checks.length)} consistency checks, ${String(pages.length)} Wiki pages, tested Wiki revision ${String(wiki["revision"]).slice(0, 7)}, ${String(probes.length)} public probes.`);
}

main();
