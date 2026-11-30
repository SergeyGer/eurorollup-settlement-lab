/**
 * PUB-01 guard: the main README stays a short intended-journey page and delegates long
 * material to the documented destinations. Fails when the required first-click elements are
 * missing, when the page grows back into a manual, or when the move map is absent.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
const moveMapPath = "docs/verification/s23-readme-diet.md";
const failures: string[] = [];
function check(condition: boolean, message: string): void {
  if (!condition) failures.push(message);
}

const lineCount = readme.split("\n").length;
check(lineCount <= 120, `README is a short page (${String(lineCount)} lines, limit 120)`);
const required = [
  "Synthetic data only",
  "Watch the 60-second film",
  "Try the G01 portfolio",
  "Run the P01 cutoff experiment",
  "Verify a receipt",
  "Wiki",
  "pnpm install",
  "pnpm test",
  "pnpm dev",
  "pnpm verify --pack evidence/g01",
  "Apache-2.0",
  "media/social-preview/approved-1280x640.png",
  "docs/verification/",
];
for (const marker of required) check(readme.includes(marker), `README keeps the required element: ${marker}`);
// Long-form material must live in the destinations rather than the README.
const delegatedHeadings = ["## Golden fixtures", "## Replay preview", "## Local API lab", "## AI Policy Lab", "## Live local model", "## Eligibility and euro sponsorship", "## Controlled rollup devnet and bridge evidence", "## Economics and operations", "## Quick start", "## Repository layout", "## Delivery status and roadmap"];
for (const heading of delegatedHeadings) check(!readme.includes(heading), `README delegates the long section ${heading}`);
check(existsSync(join(repoRoot, moveMapPath)), `the PUB-01 move map exists at ${moveMapPath}`);
if (existsSync(join(repoRoot, moveMapPath))) {
  const moveMap = readFileSync(join(repoRoot, moveMapPath), "utf8");
  for (const destination of ["/wiki/Fixtures", "/wiki/Policy-Lab", "/wiki/Development-Setup", "/wiki/Architecture", "/wiki/Partner-API", "/wiki/Rollup-Devnet", "/wiki/Releases", "/wiki/Roadmap", "/wiki/Release-Film", "/wiki/Evidence-and-Verification"]) {
    check(moveMap.includes(destination), `the move map names the destination ${destination}`);
  }
}
if (failures.length > 0) {
  console.error("README guard failed:");
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}
console.log(`README guard passed: ${String(lineCount)} lines, required first clicks present, long material delegated, move map complete.`);
