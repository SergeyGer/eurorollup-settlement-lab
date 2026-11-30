/**
 * S28 / TRACE-01 browser evidence for the read-only public trace view.
 *
 * Serves the built replay, opens the direct `?view=trace` destination, checks the joined
 * identifiers and verification badges, exercises the JSON download, reloads the direct URL,
 * captures desktop and 390 px screenshots and records the committed trace pack digest.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "playwright";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const evidenceDir = join(repoRoot, "evidence", "s28");
const mediaDir = join(repoRoot, "docs", "media");
const dist = join(repoRoot, "apps", "web", "dist");
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const trace = JSON.parse(readFileSync(join(evidenceDir, "trace-pack.json"), "utf8")) as Record<string, any>;

function startServer(): Promise<{ server: Server; url: string }> {
  const mime: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".mp4": "video/mp4" };
  const server = createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url ?? "/", "http://127.0.0.1").pathname);
    const file = pathname === "/" ? join(dist, "index.html") : join(dist, pathname);
    try {
      if (!file.startsWith(dist)) throw new Error("outside dist");
      const bytes = readFileSync(file);
      response.writeHead(200, { "content-type": mime[file.slice(file.lastIndexOf("."))] ?? "application/octet-stream" });
      response.end(bytes);
    } catch {
      response.writeHead(404); response.end("not found");
    }
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => {
    const address = server.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;
    resolve({ server, url: `http://127.0.0.1:${String(port)}/` });
  }));
}

async function main(): Promise<void> {
  mkdirSync(evidenceDir, { recursive: true });
  mkdirSync(mediaDir, { recursive: true });
  execFileSync("pnpm", ["build"], { cwd: repoRoot, stdio: "ignore" });
  const { server, url } = await startServer();
  let browser: Browser | null = null;
  const checks: Array<Record<string, any>> = [];
  const check = (id: string, passed: boolean, observed: unknown): void => { checks.push({ id, passed, observed }); };
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    const direct = `${url}?view=trace`;
    await page.goto(direct, { waitUntil: "networkidle" });
    check("view", (await page.getByTestId("trace-view").count()) === 1, "the read-only trace view renders at ?view=trace");
    check("run-id", (await page.getByTestId("trace-run-id").innerText()) === String(trace["runId"]), "the SDK order/run id is displayed");
    check("deriving", await page.getByText("Deriving verifier MATCH").first().isVisible(), "the deriving-verifier MATCH badge is displayed");
    check("balances", await page.getByText(/Balances MATCH/).first().isVisible(), "the exact-hash balance MATCH badge is displayed");
    check("join", await page.getByText(/OrderSettled/).first().isVisible(), "the business settlement event join is displayed");
    check("blob", await page.getByText(/Blob transaction/).first().isVisible(), "the blob transaction join is displayed");
    check("beacon", await page.getByText(/Beacon slot/).first().isVisible(), "the beacon slot join is displayed");
    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("trace-download").click();
    const download = await downloadPromise;
    const downloadPath = join(mediaDir, "s28-trace-download.json");
    await download.saveAs(downloadPath);
    const downloaded = JSON.parse(readFileSync(downloadPath, "utf8")) as Record<string, any>;
    check("download", download.suggestedFilename() === "trace-pack.json" && downloaded["runId"] === trace["runId"], `${download.suggestedFilename()} with the committed run id`);
    await page.reload({ waitUntil: "networkidle" });
    check("reload", (await page.getByTestId("trace-view").count()) === 1, "the direct view survives a reload");
    await page.screenshot({ path: join(mediaDir, "s28-trace-view.png"), fullPage: true });
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await phone.goto(direct, { waitUntil: "networkidle" });
    const phoneWidth = await phone.evaluate(() => document.documentElement.scrollWidth);
    check("phone", phoneWidth <= 390, `390 px layout has no horizontal overflow (scrollWidth=${String(phoneWidth)})`);
    await phone.screenshot({ path: join(mediaDir, "s28-trace-view-phone.png"), fullPage: true });
    check("page-errors", pageErrors.length === 0, pageErrors.length === 0 ? "no page errors" : pageErrors.slice(0, 3).join("; "));
    const evidence = {
      schemaVersion: "1.0.0",
      reportId: "S28-TRACE-01-view",
      generatedBy: "pnpm s28:capture",
      generatedAt: new Date().toISOString(),
      commit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim(),
      packDigest: trace["manifest"]?.["packDigest"],
      runId: trace["runId"],
      url: direct,
      checks,
      passed: checks.every((entry) => entry["passed"] === true),
      screenshots: ["s28-trace-view.png", "s28-trace-view-phone.png"].map((name) => ({ file: `docs/media/${name}`, sha256: sha256(readFileSync(join(mediaDir, name))) })),
      download: { file: "docs/media/s28-trace-download.json", sha256: sha256(readFileSync(downloadPath)), runId: downloaded["runId"] },
    };
    writeFileSync(join(evidenceDir, "trace-view.json"), `${JSON.stringify(evidence, null, 2)}\n`);
    console.log(`trace view evidence: ${String(checks.filter((entry) => entry["passed"]).length)}/${String(checks.length)} checks passed; screenshots and download recorded`);
    if (evidence.passed !== true) process.exitCode = 1;
  } finally {
    if (browser !== null) await browser.close();
    server.close();
  }
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
