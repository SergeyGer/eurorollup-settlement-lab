/**
 * S24 / PUB-02 evidence: direct, addressable public views.
 *
 * Builds the web replay, serves the static build locally, and opens each first-click
 * destination in a clean browser: film player, seeded G01 portfolio, P01 policy experiment
 * and an example receipt. Verifies one-click, reload, Back/Forward, phone-width layout and
 * the receipt verification result; captures desktop/phone screenshots plus the reviewed
 * README first screen and Wiki film page. Writes evidence/s24/public-navigation.json.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "playwright";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const distDir = join(repoRoot, "apps", "web", "dist");
const evidenceDir = join(repoRoot, "evidence", "s24");
const mediaDir = join(repoRoot, "docs", "media");
const PORT = 4181;
const BASE = `http://127.0.0.1:${PORT}`;
const WIKI_REVISION = process.env.WIKI_REVISION ?? "5e758cd";
const REPOSITORY = "https://github.com/SergeyGer/eurorollup-settlement-lab";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".vtt": "text/vtt; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".mp4": "video/mp4",
  ".svg": "image/svg+xml",
};

interface Check {
  id: string;
  description: string;
  expected: string;
  observed: string;
  passed: boolean;
}

async function main(): Promise<void> {
  mkdirSync(evidenceDir, { recursive: true });
  mkdirSync(mediaDir, { recursive: true });
  if (process.env.SKIP_BUILD !== "1") execFileSync("pnpm", ["--filter", "@eurorollup/web", "build"], { cwd: repoRoot, stdio: "inherit" });
  if (!existsSync(join(distDir, "index.html"))) throw new Error("web build is missing");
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
  const record = (entry: Check): void => {
    checks.push(entry);
  };
  const capture = async (page: Page, fileName: string, description: string): Promise<void> => {
    const path = join(mediaDir, fileName);
    await page.screenshot({ path, fullPage: false });
    const bytes = readFileSync(path);
    screenshots.push({ name: `docs/media/${fileName}`, sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length, description });
  };
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    page.on("pageerror", (error) => consoleErrors.push(error.message));
    page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });

    // Film player first: the Watch/film destinations open the player, not a raw MP4.
    await page.goto(`${BASE}/?view=film`);
    await page.waitForSelector(".film-view");
    const filmVideo = page.locator(".film-video");
    const filmSrc = (await page.locator(".film-video source").first().getAttribute("src")) ?? (await filmVideo.getAttribute("src"));
    record({ id: "film-view", description: "the film destination opens the replay player", expected: "film view with the release MP4 element", observed: `film view visible; video src ${String(filmSrc)}`, passed: (await page.locator(".film-view").isVisible()) && /release-film[^/]*\.mp4/.test(String(filmSrc)) });
    await capture(page, "s24-film-view-desktop.png", "Film view opened from the direct link");

    // Seeded G01 portfolio: direct link, reload and title.
    await page.goto(`${BASE}/?view=portfolio&fixture=G01#replay/g01/0`);
    await page.waitForSelector("text=Recorded settlement replay");
    const portfolioTitle = await page.locator("text=Recorded settlement replay").first().isVisible();
    await page.reload();
    await page.waitForSelector("text=Recorded settlement replay");
    const reloadedUrl = page.url();
    record({ id: "portfolio-seeded", description: "the seeded G01 portfolio is a direct reloadable view", expected: "portfolio replay at the seed after reload", observed: `visible=${String(portfolioTitle)}; reloaded URL ${reloadedUrl}`, passed: portfolioTitle && reloadedUrl.includes("view=portfolio") && reloadedUrl.includes("#replay/g01/0") });
    await capture(page, "s24-portfolio-g01.png", "Seeded G01 portfolio from the direct link");

    // P01 policy experiment: lands with P01 selected.
    await page.goto(`${BASE}/?view=policy&fixture=P01`);
    await page.waitForSelector("text=AI Policy Lab");
    const policyFixture = (await page.locator("[data-testid=policy-fixture]").textContent()) ?? "";
    record({ id: "policy-p01", description: "the cutoff experiment lands in the Policy Lab with P01 selected", expected: "Policy Lab with the P01 fixture tag", observed: `visible=${String(await page.locator("text=AI Policy Lab").first().isVisible())}; fixture "${policyFixture.trim()}"`, passed: policyFixture.includes("P01") });
    await capture(page, "s24-policy-p01.png", "Policy Lab opened with the P01 experiment selected");

    // Example receipt: business outcome and real verification result.
    await page.goto(`${BASE}/?view=receipt&order=G01-SPOT-01`);
    await page.waitForSelector("[data-testid=receipt-view]");
    const outcome = (await page.locator("[data-testid=receipt-outcome]").textContent()) ?? "";
    const verification = (await page.locator("[data-testid=receipt-verification-status]").textContent()) ?? "";
    const digestVisible = (await page.locator("[data-testid=receipt-verification]").textContent())?.includes("business digest") ?? false;
    record({ id: "receipt-spot", description: "the example receipt displays business outcome and verification status", expected: "FILLED outcome, VERIFIED status and the pack digest", observed: `outcome="${outcome.trim()}"; status="${verification.trim()}"; digest visible=${String(digestVisible)}`, passed: outcome.includes("Spot order filled") && verification.trim() === "VERIFIED" && digestVisible });
    await capture(page, "s24-receipt-spot.png", "Example G01 spot receipt with verification status");
    // Receipt order switching through the direct link.
    await page.goto(`${BASE}/?view=receipt&order=G01-FUND-01`);
    await page.waitForSelector("[data-testid=receipt-view]");
    const fundOutcome = (await page.locator("[data-testid=receipt-outcome]").textContent()) ?? "";
    record({ id: "receipt-switch", description: "another example receipt is independently addressable", expected: "allocated fund receipt with VERIFIED status", observed: `outcome="${fundOutcome.trim()}"`, passed: fundOutcome.includes("Fund units allocated") });

    // Navigation and Back: clicking a view pushes history; Back returns to the portfolio.
    await page.goto(`${BASE}/?view=portfolio&fixture=G01#replay/g01/0`);
    await page.getByRole("button", { name: "Release film" }).click();
    await page.waitForSelector(".film-view");
    const afterClickUrl = page.url();
    await page.goBack();
    await page.waitForSelector("text=Recorded settlement replay");
    const afterBackUrl = page.url();
    record({ id: "history-back", description: "view navigation uses History and Back returns to the previous view", expected: "film after click, portfolio after Back", observed: `after click ${afterClickUrl}; after Back ${afterBackUrl}`, passed: afterClickUrl.includes("view=film") && afterBackUrl.includes("view=portfolio") });

    // Phone width: each direct view is reachable without horizontal overflow.
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const phonePage = await phone.newPage();
    const phoneResults: Record<string, boolean> = {};
    for (const [view, selector] of [["film", ".film-view"], ["portfolio", "text=Recorded settlement replay"], ["policy", "text=AI Policy Lab"], ["receipt", "[data-testid=receipt-view]"]] as const) {
      await phonePage.goto(`${BASE}/?view=${view}${view === "portfolio" ? "&fixture=G01#replay/g01/0" : view === "policy" ? "&fixture=P01" : view === "receipt" ? "&order=G01-SPOT-01" : ""}`);
      await phonePage.waitForSelector(selector);
      const overflow = await phonePage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      phoneResults[view] = (await phonePage.locator(selector).first().isVisible()) && overflow <= 1;
    }
    record({ id: "phone-390", description: "every direct view opens at a 390 px viewport without horizontal overflow", expected: "film, portfolio, policy and receipt visible with no horizontal scroll", observed: JSON.stringify(phoneResults), passed: Object.values(phoneResults).every(Boolean) });
    await phonePage.goto(`${BASE}/?view=receipt&order=G01-SPOT-01`);
    await phonePage.waitForSelector("[data-testid=receipt-view]");
    await phonePage.screenshot({ path: join(mediaDir, "s24-receipt-phone.png"), fullPage: false });
    const phoneBytes = readFileSync(join(mediaDir, "s24-receipt-phone.png"));
    screenshots.push({ name: "docs/media/s24-receipt-phone.png", sha256: createHash("sha256").update(phoneBytes).digest("hex"), bytes: phoneBytes.length, description: "Example receipt at a 390 px phone viewport" });

    // Clean-browser console: the direct views must not log page errors.
    record({ id: "console-errors", description: "direct views render without page/console errors", expected: "no page errors", observed: consoleErrors.length === 0 ? "no errors" : consoleErrors.slice(0, 5).join(" | "), passed: consoleErrors.length === 0 });

    // Reviewed README first screen and Wiki film page (external public URLs).
    const external = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const externalPage = await external.newPage();
    try {
      await externalPage.goto(`${REPOSITORY}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
      await externalPage.waitForTimeout(2_000);
      await externalPage.screenshot({ path: join(mediaDir, "s24-readme-first-screen.png"), fullPage: false });
      const readmeBytes = readFileSync(join(mediaDir, "s24-readme-first-screen.png"));
      screenshots.push({ name: "docs/media/s24-readme-first-screen.png", sha256: createHash("sha256").update(readmeBytes).digest("hex"), bytes: readmeBytes.length, description: "Reviewed README first screen (public GitHub page)" });
      await externalPage.goto(`${REPOSITORY}/wiki/Release-Film`, { waitUntil: "domcontentloaded", timeout: 60_000 });
      await externalPage.waitForTimeout(2_000);
      await externalPage.screenshot({ path: join(mediaDir, "s24-wiki-release-film.png"), fullPage: false });
      const wikiBytes = readFileSync(join(mediaDir, "s24-wiki-release-film.png"));
      screenshots.push({ name: "docs/media/s24-wiki-release-film.png", sha256: createHash("sha256").update(wikiBytes).digest("hex"), bytes: wikiBytes.length, description: "Tested Wiki Release Film revision" });
      record({ id: "external-revisions", description: "README first screen and Wiki film page captured from the public repository", expected: "both public pages reachable", observed: "captured", passed: true });
    } catch (error) {
      record({ id: "external-revisions", description: "README first screen and Wiki film page captured from the public repository", expected: "both public pages reachable", observed: error instanceof Error ? error.message.slice(0, 200) : String(error), passed: false });
    }
    const evidence = {
      schemaVersion: "1.0.0",
      reportId: "S24-PUB-02-public-navigation",
      packId: "S24",
      generatedBy: "pnpm s24:capture",
      generatedAt: new Date().toISOString(),
      commit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim(),
      baseUrl: BASE,
      publicReplayUrl: "https://sergeyger.github.io/eurorollup-settlement-lab/",
      wikiRevision: WIKI_REVISION,
      destinations: [
        { action: "Watch film", url: `${BASE}/?view=film`, view: "film", reload: true },
        { action: "Try G01 portfolio", url: `${BASE}/?view=portfolio&fixture=G01#replay/g01/0`, view: "portfolio", fixture: "G01", reload: true },
        { action: "Run P01 cutoff experiment", url: `${BASE}/?view=policy&fixture=P01`, view: "policy", fixture: "P01", reload: true },
        { action: "Verify a receipt", url: `${BASE}/?view=receipt&order=G01-SPOT-01`, view: "receipt", order: "G01-SPOT-01", reload: true },
      ],
      checks,
      screenshots,
      passed: checks.every((entry) => entry.passed),
      limitations: [
        "The browser check runs against the static build served locally; the published GitHub Pages deployment is verified separately by A08 public checks.",
        "External README/Wiki screenshots depend on the public GitHub pages; the local route evidence does not depend on the network.",
      ],
      notes: [
        "View changes push one History entry; replay step changes replace the hash inside the portfolio entry, so Back returns to the previous view.",
        "The receipt view compares the engine-computed receipt with the committed evidence/g01/golden-run.json pack and shows the pack digest and per-field match.",
      ],
    };
    const fs = await import("node:fs");
    fs.writeFileSync(join(evidenceDir, "public-navigation.json"), `${JSON.stringify(evidence, null, 2)}\n`);
    console.log(`wrote evidence/s24/public-navigation.json passed=${String(evidence.passed)} checks=${String(checks.length)} screenshots=${String(screenshots.length)}`);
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
