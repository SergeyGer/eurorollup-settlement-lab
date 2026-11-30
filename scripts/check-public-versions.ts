/**
 * PUB-03 version-consistency guard.
 *
 * Checks the declared current release/media reference against the repository README, the
 * public Wiki pages and the published release assets. The stale-link test fails when a
 * current-intent destination still points at an older tag even though the older URL returns
 * HTTP 200. Writes evidence/s25/public-versions.json.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  firstCurrentMediaLink,
  publishedReleaseClaim,
  staleMediaLinks,
  tagVersion,
  type MediaLink,
} from "./lib/public-versions.js";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const evidenceDir = join(repoRoot, "evidence", "s25");
const WIKI_GIT = "https://github.com/SergeyGer/eurorollup-settlement-lab.wiki.git";
const OFFICIAL = "https://raw.githubusercontent.com/wiki/SergeyGer/eurorollup-settlement-lab";
const json = (value: unknown): string => JSON.stringify(value, null, 2);
interface Check {
  id: string;
  description: string;
  expected: string;
  observed: string;
  passed: boolean;
}

async function probe(url: string): Promise<{ url: string; status: number; finalUrl: string; ok: boolean }> {
  try {
    const response = await fetch(url, { redirect: "follow", headers: { "user-agent": "eurorollup-pub03-check" } });
    // Release assets redirect to short-lived signed CDN URLs; keep only the stable origin and
    // path so the evidence does not store expiring tokens.
    const final = new URL(response.url);
    const finalUrl = final.search.length > 0 ? `${final.origin}${final.pathname}` : response.url;
    return { url, status: response.status, finalUrl, ok: response.ok };
  } catch (error) {
    return { url, status: 0, finalUrl: url, ok: false };
  }
}
async function fetchText(url: string): Promise<{ ok: boolean; status: number; text: string }> {
  try {
    const response = await fetch(url, { redirect: "follow", headers: { "user-agent": "eurorollup-pub03-check" } });
    return { ok: response.ok, status: response.status, text: response.ok ? await response.text() : "" };
  } catch {
    return { ok: false, status: 0, text: "" };
  }
}

async function main(): Promise<void> {
  mkdirSync(evidenceDir, { recursive: true });
  const current = JSON.parse(readFileSync(join(repoRoot, "docs/release/current.json"), "utf8")) as Record<string, any>;
  const currentTag = String(current["tag"]);
  const checks: Check[] = [];
  const add = (entry: Check): void => { checks.push(entry); };

  // 1. The declared reference is internally consistent.
  add({ id: "current-reference", description: "the declared current release reference is internally consistent", expected: "tag, version and release URL agree", observed: `tag=${currentTag}; version=${String(current["version"])}; url=${String(current["releaseUrl"])}`, passed: `v${String(current["version"])}` === currentTag && String(current["releaseUrl"]).endsWith(`/${currentTag}`) });
  const media = current["media"] as Record<string, string>;
  const mediaTags = new Set(Object.values(media).map((url) => /\/download\/(v[0-9.]+)\//.exec(url)?.[1]).filter((tag): tag is string => tag !== undefined));
  add({ id: "media-reference", description: "the declared media URLs use the current release", expected: `all film media under ${currentTag}`, observed: JSON.stringify([...mediaTags]), passed: [...mediaTags].every((tag) => tag === currentTag) });
  const entryPoints = current["entryPoints"] as Record<string, string>;

  // 2. README: current tag and first-click destinations, no stale media links.
  const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
  add({ id: "readme-current-tag", description: "README names the current release and release URL", expected: `${currentTag} and ${String(current["releaseUrl"])}`, observed: `tag present=${String(readme.includes(currentTag))}; url present=${String(readme.includes(String(current["releaseUrl"])))}`, passed: readme.includes(currentTag) && readme.includes(String(current["releaseUrl"])) });
  const readmeStale = staleMediaLinks(readme, currentTag);
  add({ id: "readme-stale-media", description: "README has no current-intent film link to an older release", expected: "no stale film media links", observed: readmeStale.map((link) => `${link.tag}/${link.asset}`).join(", ") || "none", passed: readmeStale.length === 0 });
  const missingEntryPoints = Object.entries(entryPoints).filter(([, url]) => !readme.includes(url));
  add({ id: "readme-entry-points", description: "README first-click links match the declared destinations", expected: Object.keys(entryPoints).join(", "), observed: missingEntryPoints.length === 0 ? "all present" : `missing ${missingEntryPoints.map(([name]) => name).join(", ")}`, passed: missingEntryPoints.length === 0 });

  // 3. Wiki pages: fetch the public raw pages, detect stale-but-reachable media links.
  const pageResults: Array<Record<string, unknown>> = [];
  const wikiPages = current["wiki"]["pages"] as string[];
  // Read the revision readers actually see. A shallow clone is authoritative; the raw
  // endpoint can lag behind the freshly pushed Wiki commit and is only a fallback.
  const wikiDir = mkdtempSync(join(tmpdir(), "eurorollup-wiki-"));
  let wikiRevision: string | null = null;
  let wikiMethod = "git-clone";
  try {
    execFileSync("git", ["clone", "--depth", "1", "--quiet", WIKI_GIT, wikiDir], { stdio: "ignore" });
    wikiRevision = execFileSync("git", ["rev-parse", "HEAD"], { cwd: wikiDir, encoding: "utf8" }).trim();
  } catch {
    wikiMethod = "raw-fallback";
    wikiRevision = null;
  }
  for (const page of wikiPages) {
    const url = `${OFFICIAL}/${page}.md`;
    let fetched: { ok: boolean; status: number; text: string };
    if (wikiMethod === "git-clone") {
      const pagePath = join(wikiDir, `${page}.md`);
      try {
        fetched = { ok: true, status: 200, text: readFileSync(pagePath, "utf8") };
      } catch {
        fetched = { ok: false, status: 404, text: "" };
      }
    } else {
      fetched = await fetchText(url);
    }
    const stale = fetched.ok ? staleMediaLinks(fetched.text, currentTag) : [];
    const staleProbes = [] as Array<Record<string, unknown>>;
    for (const link of stale as MediaLink[]) {
      const result = await probe(link.url);
      staleProbes.push({ tag: link.tag, asset: link.asset, status: result.status, reachable: result.ok, line: link.line, section: link.section });
    }
    const claim = fetched.ok ? publishedReleaseClaim(fetched.text) : null;
    const firstFilm = fetched.ok ? firstCurrentMediaLink(fetched.text) : null;
    const result = {
      page,
      url,
      status: fetched.status,
      reachable: fetched.ok,
      bytes: fetched.text.length,
      staleMediaLinks: staleProbes,
      releaseClaim: claim,
      firstCurrentMediaLink: firstFilm === null ? null : { tag: firstFilm.tag, asset: firstFilm.asset, section: firstFilm.section },
      tagMentioned: fetched.ok ? fetched.text.includes(currentTag) : false,
    };
    pageResults.push(result);
    add({ id: `wiki-${page}-reachable`, description: `the ${page} Wiki page is publicly readable`, expected: "HTTP 200", observed: `HTTP ${String(fetched.status)}`, passed: fetched.ok });
    add({ id: `wiki-${page}-stale`, description: `the ${page} Wiki page has no stale current-intent film media link`, expected: `film links under ${currentTag} outside archive sections`, observed: staleProbes.length === 0 ? "none" : `${String(staleProbes.length)} stale (reachable=${String(staleProbes.filter((entry) => entry["reachable"] === true).length)})`, passed: staleProbes.length === 0 });
    if (page === "Home" || page === "Status") {
      add({ id: `wiki-${page}-current-tag`, description: `the ${page} Wiki page names the current release`, expected: currentTag, observed: fetched.ok ? `current=${String(fetched.text.includes(currentTag))}; claim=${String(claim)}` : "page unavailable", passed: fetched.ok && fetched.text.includes(currentTag) && (claim === null || claim === tagVersion(currentTag)) });
    }
    if (page === "Release-Film") {
      add({ id: "wiki-Release-Film-first-media", description: "the first current-intent film media link on the Wiki film page points at the current release", expected: currentTag, observed: firstFilm === null ? "no media link" : `${firstFilm.tag}/${firstFilm.asset}`, passed: firstFilm !== null && firstFilm.tag === currentTag });
    }
    if (page === "Public-Replay" || page === "Release-Verification") {
      add({ id: `wiki-${page}-current-tag`, description: `the ${page} Wiki page is aligned with the current release`, expected: currentTag, observed: fetched.ok ? `current=${String(fetched.text.includes(currentTag))}` : "page unavailable", passed: fetched.ok && fetched.text.includes(currentTag) });
    }
  }

  // 4. The web player uses the declared current release, not a hard-coded old tag.
  const filmView = readFileSync(join(repoRoot, "apps", "web", "src", "ReleaseFilmView.tsx"), "utf8");
  add({ id: "web-player-current", description: "the web film player derives its MP4 from the declared current release", expected: "currentRelease.media.mp4 and no hard-coded v1.0/v1.1 download URL", observed: `uses current declaration=${String(filmView.includes("currentRelease.media.mp4"))}; hard-coded old tag=${String(/releases\/download\/v1\.(0|1)\.0\//.test(filmView))}`, passed: filmView.includes("currentRelease.media.mp4") && !/releases\/download\/v1\.(0|1)\.0\//.test(filmView) });

  // 5. Public probes: current release page, media assets, player and replay.
  const probeUrls = [String(current["releaseUrl"]), media["mp4"], media["vtt"], media["transcript"], entryPoints["film"], String(current["publicReplayUrl"])];
  const probes = [] as Array<Record<string, unknown>>;
  for (const url of probeUrls) {
    const result = await probe(url);
    probes.push({ url, status: result.status, ok: result.ok, finalUrl: result.finalUrl });
    add({ id: `public-${url.split("/").slice(-1)[0] ?? url}`, description: `the public destination ${url.slice(0, 90)}… resolves`, expected: "HTTP 200", observed: `HTTP ${String(result.status)}`, passed: result.ok });
  }

  rmSync(wikiDir, { recursive: true, force: true });
  const evidence = {
    schemaVersion: "1.0.0",
    reportId: "S25-PUB-03-public-version-consistency",
    packId: "S25",
    generatedBy: "pnpm check:public-versions",
    generatedAt: new Date().toISOString(),
    commit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim(),
    current: { tag: currentTag, version: current["version"], releaseUrl: current["releaseUrl"], mediaSourceTag: media["sourceTag"] },
    wiki: { method: wikiMethod, revision: wikiRevision, pages: wikiPages },
    wikiPages: pageResults,
    probes,
    checks,
    passed: checks.every((entry) => entry.passed),
    notes: [
      "Stale-but-reachable: older film assets can return HTTP 200; the guard fails any current-intent link outside an archive/historical section even when the target resolves.",
      "Wiki pages are read from the public raw Wiki endpoint, so the guard checks the revision readers actually see.",
    ],
  };
  writeFileSync(join(evidenceDir, "public-versions.json"), `${json(evidence)}\n`);
  const failed = checks.filter((entry) => !entry.passed);
  console.log(`PUB-03 version consistency: ${String(checks.length - failed.length)}/${String(checks.length)} checks passed${failed.length === 0 ? "" : `, ${String(failed.length)} failed`}`);
  for (const entry of failed) console.error(`- ${entry.id}: ${entry.observed}`);
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
