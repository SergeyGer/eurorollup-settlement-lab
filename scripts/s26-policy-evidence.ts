/**
 * S26 / UI-01 evidence: the inline Policy Lab comparison evidence summary.
 *
 * Loads the recorded P01 proposal, confirms and compares, then checks the focused inline
 * summary: deterministic comparison identifier, source, affected order (F-1530 on the
 * reference run), both quantities, digest and the actual verification result. Verifies
 * keyboard activation (Enter opens, Escape closes and returns focus), the Download JSON
 * action inside the summary and the 390 px viewport. Writes evidence/s26/policy-evidence.json.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "playwright";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const distDir = join(repoRoot, "apps", "web", "dist");
const evidenceDir = join(repoRoot, "evidence", "s26");
const mediaDir = join(repoRoot, "docs", "media");
const PORT = 4182;
const BASE = `http://127.0.0.1:${PORT}`;
const MIME: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".vtt": "text/vtt; charset=utf-8", ".md": "text/markdown; charset=utf-8", ".mp4": "video/mp4", ".svg": "image/svg+xml" };
interface Check { id: string; description: string; expected: string; observed: string; passed: boolean; }
const json = (value: unknown): string => JSON.stringify(value, null, 2);

async function runScenario(page: Page): Promise<void> {
  await page.goto(`${BASE}/?view=policy&fixture=P01`);
  await page.waitForSelector("text=AI Policy Lab");
  await page.getByRole("button", { name: "Load recorded proposal" }).click();
  await page.getByRole("button", { name: "Confirm and compare" }).click();
  await page.waitForSelector("[data-testid=comparison-evidence-trigger]");
}

async function main(): Promise<void> {
  mkdirSync(evidenceDir, { recursive: true });
  mkdirSync(mediaDir, { recursive: true });
  if (process.env.SKIP_BUILD !== "1") execFileSync("pnpm", ["--filter", "@eurorollup/web", "build"], { cwd: repoRoot, stdio: "inherit" });
  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", BASE);
    const relative = normalize(decodeURIComponent(url.pathname)).replace(/^\/+/, "");
    let filePath = join(distDir, relative.length === 0 ? "index.html" : relative);
    if (!existsSync(filePath) || statSync(filePath).isDirectory()) filePath = join(distDir, "index.html");
    response.setHeader("content-type", MIME[extname(filePath)] ?? "application/octet-stream");
    response.end(readFileSync(filePath));
  });
  await new Promise<void>((resolve) => server.listen(PORT, "127.0.0.1", resolve));
  const checks: Check[] = [];
  const screenshots: Array<{ name: string; sha256: string; bytes: number; description: string }> = [];
  const add = (check: Check): void => { checks.push(check); };
  const capture = async (page: Page, fileName: string, description: string): Promise<void> => {
    await page.screenshot({ path: join(mediaDir, fileName), fullPage: false });
    const bytes = readFileSync(join(mediaDir, fileName));
    screenshots.push({ name: `docs/media/${fileName}`, sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length, description });
  };
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
    const page = await context.newPage();
    await runScenario(page);
    const trigger = page.locator("[data-testid=comparison-evidence-trigger]");
    const triggerVisible = await trigger.isVisible();
    await trigger.click();
    const panel = page.locator("[data-testid=comparison-evidence]");
    await panel.waitFor();
    const comparisonId = ((await page.locator("[data-testid=evidence-comparison-id]").textContent()) ?? "").trim();
    const verification = ((await page.locator("[data-testid=evidence-verification]").textContent()) ?? "").trim();
    const baselineUnits = ((await page.locator("[data-testid=evidence-baseline-units]").textContent()) ?? "").trim();
    const candidateUnits = ((await page.locator("[data-testid=evidence-candidate-units]").textContent()) ?? "").trim();
    const baselineDate = ((await page.locator("[data-testid=evidence-baseline-date]").textContent()) ?? "").trim();
    const candidateDate = ((await page.locator("[data-testid=evidence-candidate-date]").textContent()) ?? "").trim();
    const panelText = (await panel.textContent()) ?? "";
    add({ id: "summary-open", description: "the inline evidence summary opens from the comparison", expected: "trigger visible and panel with the comparison evidence", observed: `trigger=${String(triggerVisible)}; panel=${String(await panel.isVisible())}`, passed: triggerVisible && (await panel.isVisible()) });
    add({ id: "comparison-id", description: "the deterministic comparison identifier is shown in offline replay", expected: "a deterministic comparison ID", observed: comparisonId.slice(0, 80), passed: /^[0-9a-f]{64}$/.test(comparisonId) });
    add({ id: "affected-order", description: "F-1530 is selected as the affected order on the reference run", expected: "F-1530 in the summary", observed: panelText.includes("P01-F-1530") ? "P01-F-1530 present" : panelText.slice(0, 120), passed: panelText.includes("P01-F-1530") });
    add({ id: "both-quantities", description: "both baseline and candidate quantities are legible in the summary", expected: "3.125000 Friday and 3.000000 Monday", observed: `${baselineDate} ${baselineUnits} → ${candidateDate} ${candidateUnits}`, passed: baselineUnits.includes("3.125000") && candidateUnits.includes("3.000000") });
    add({ id: "verification", description: "the actual verification result is displayed", expected: "VERIFIED against the committed CLI pack", observed: verification, passed: verification === "VERIFIED" });
    add({ id: "source", description: "the summary names the fixture, source and revision", expected: "P01 fixture and recorded source", observed: panelText.includes("P01") && panelText.includes("Recorded") ? "P01 / recorded source present" : "missing", passed: panelText.includes("P01") && panelText.includes("Recorded") && panelText.includes("revision") });
    await capture(page, "s26-policy-evidence.png", "Inline comparison evidence summary (desktop)");

    // Download JSON inside the summary.
    const downloadPromise = page.waitForEvent("download");
    await page.locator("[data-testid=evidence-download]").click();
    const download = await downloadPromise;
    const downloadPath = await download.path();
    const downloaded = downloadPath === null ? null : JSON.parse(readFileSync(downloadPath, "utf8")) as Record<string, any>;
    add({ id: "download-json", description: "Download JSON inside the summary exports the focused evidence", expected: "a JSON file with the order, quantities, digest and verification", observed: `file=${download.suggestedFilename()}; order=${String(downloaded?.["order"]?.["orderId"])}; verification=${String(downloaded?.["verification"])}`, passed: download.suggestedFilename() === "p01-comparison-evidence.json" && downloaded !== null && downloaded["order"]["orderId"] === "P01-F-1530" && downloaded["verification"] === "VERIFIED" && typeof downloaded["comparisonId"] === "string" });

    // Keyboard activation: Enter opens, Escape closes and focus returns to the trigger.
    await page.locator("[data-testid=comparison-evidence-close]").click();
    await page.locator("[data-testid=comparison-evidence-trigger]").focus();
    await page.keyboard.press("Enter");
    await panel.waitFor();
    const focusedPanel = await page.evaluate(() => document.activeElement?.getAttribute("data-testid") === "comparison-evidence");
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "detached" });
    const focusReturned = await page.evaluate(() => document.activeElement?.getAttribute("data-testid") === "comparison-evidence-trigger");
    add({ id: "keyboard", description: "keyboard activation opens the summary and Escape closes it with focus return", expected: "Enter opens, Escape closes, focus returns to the trigger", observed: `panelFocused=${String(focusedPanel)}; focusReturned=${String(focusReturned)}`, passed: focusedPanel && focusReturned });

    // Row evidence selection: the second order row opens its focused evidence.
    await page.getByRole("button", { name: "Open the comparison evidence for P01-F-1450" }).click();
    await panel.waitFor();
    const selected1450 = (await panel.textContent())?.includes("P01-F-1450") ?? false;
    add({ id: "order-selection", description: "another order row opens its own focused evidence", expected: "summary shows P01-F-1450 after selecting its row", observed: `P01-F-1450 selected=${String(selected1450)}`, passed: selected1450 });

    // 390 px viewport: the summary is readable without horizontal overflow.
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const phonePage = await phone.newPage();
    await runScenario(phonePage);
    await phonePage.locator("[data-testid=comparison-evidence-trigger]").click();
    await phonePage.locator("[data-testid=comparison-evidence]").waitFor();
    const overflow = await phonePage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const phoneQuantities = await phonePage.locator("[data-testid=evidence-baseline-units]").isVisible() && await phonePage.locator("[data-testid=evidence-candidate-units]").isVisible();
    add({ id: "phone-390", description: "the evidence summary is readable at a 390 px viewport", expected: "no horizontal overflow and both quantities visible", observed: `overflow=${String(overflow)}; quantitiesVisible=${String(phoneQuantities)}`, passed: overflow <= 1 && phoneQuantities });
    await phonePage.screenshot({ path: join(mediaDir, "s26-policy-evidence-phone.png"), fullPage: false });
    const phoneBytes = readFileSync(join(mediaDir, "s26-policy-evidence-phone.png"));
    screenshots.push({ name: "docs/media/s26-policy-evidence-phone.png", sha256: createHash("sha256").update(phoneBytes).digest("hex"), bytes: phoneBytes.length, description: "Inline comparison evidence summary at 390 px" });

    const evidence = {
      schemaVersion: "1.0.0",
      reportId: "S26-UI-01-policy-evidence-summary",
      packId: "S26",
      generatedBy: "pnpm s26:capture",
      generatedAt: new Date().toISOString(),
      commit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim(),
      scenario: { fixture: "P01", input: "recorded proposal", referenceAffectedOrder: "P01-F-1530" },
      comparisonId,
      summary: {
        affectedOrder: "P01-F-1530",
        baseline: { dealingDate: baselineDate, unitsBase: baselineUnits },
        candidate: { dealingDate: candidateDate, unitsBase: candidateUnits },
        verification,
        download: downloaded,
      },
      checks,
      screenshots,
      passed: checks.every((entry) => entry.passed),
      limitations: [
        "The browser evidence runs against the local static build; the public replay deployment is covered by A08 public checks.",
        "The summary exposes the deterministic comparison identifier; it does not claim to be a server run id in offline replay mode.",
      ],
      notes: [
        "The affected row is derived from the computed comparison (changed order ids first), not hard-coded; the reference recorded run derives F-1530.",
        "The download is a secondary action inside the summary and exports exactly the values the summary displays.",
      ],
    };
    writeFileSync(join(evidenceDir, "policy-evidence.json"), `${json(evidence)}\n`);
    console.log(`wrote evidence/s26/policy-evidence.json passed=${String(evidence.passed)} checks=${String(checks.length)}`);
    if (!evidence.passed) process.exitCode = 1;
  } finally {
    await browser?.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
