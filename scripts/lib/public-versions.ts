/**
 * Shared version-consistency rules for PUB-03.
 *
 * A "current media" link is a release-download URL for the release film assets. A link that
 * points at an older tag is a stale destination even when the older asset still resolves
 * with HTTP 200; only archive/historical sections may intentionally link older cuts.
 */

export interface MediaLink {
  readonly tag: string;
  readonly asset: string;
  readonly url: string;
  readonly line: number;
  readonly section: string;
}

/** Assets whose current-intent links must point at the declared current release. */
const CURRENT_MEDIA_ASSETS: ReadonlySet<string> = new Set([
  "release-film.mp4",
  "release-film.vtt",
  "release-film-transcript.md",
  "film-metadata.json",
  "playback-checks.json",
  "social-preview-1280x640.png",
]);

export function isCurrentMediaAsset(asset: string): boolean {
  return CURRENT_MEDIA_ASSETS.has(asset) || /^eurollup-release-film-.*\.mp4$/.test(asset);
}

const RELEASE_DOWNLOAD = /https?:\/\/github\.com\/SergeyGer\/eurorollup-settlement-lab\/releases\/download\/(v[0-9]+\.[0-9]+\.[0-9]+)\/([A-Za-z0-9._-]+)/g;

function sectionAt(text: string, index: number): string {
  const before = text.slice(0, index);
  const headings = [...before.matchAll(/^## +(.+)$/gm)];
  return headings.length === 0 ? "" : (headings[headings.length - 1]?.[1] ?? "").trim();
}

export function findMediaLinks(text: string): MediaLink[] {
  const links: MediaLink[] = [];
  for (const match of text.matchAll(RELEASE_DOWNLOAD)) {
    const url = match[0];
    const tag = match[1] ?? "";
    const asset = match[2] ?? "";
    if (!isCurrentMediaAsset(asset)) continue;
    const line = text.slice(0, match.index ?? 0).split("\n").length;
    links.push({ tag, asset, url, line, section: sectionAt(text, match.index ?? 0) });
  }
  return links;
}

export function isArchiveSection(section: string): boolean {
  return /archive|earlier|previous|historical|older cuts/i.test(section);
}

/** Links that intend the current release but point at another tag. */
export function staleMediaLinks(text: string, currentTag: string): MediaLink[] {
  return findMediaLinks(text).filter((link) => link.tag !== currentTag && !isArchiveSection(link.section));
}

/** The first current-intent media link (the primary film destination shown to readers). */
export function firstCurrentMediaLink(text: string): MediaLink | null {
  return findMediaLinks(text).find((link) => !isArchiveSection(link.section)) ?? null;
}

/** Parse a "Release vX is published" style status claim. */
export function publishedReleaseClaim(text: string): string | null {
  const match = /Release \*{0,2}v?([0-9]+\.[0-9]+\.[0-9]+)\*{0,2} is published/i.exec(text);
  return match?.[1] ?? null;
}

export function tagVersion(tag: string): string {
  return tag.replace(/^v/, "");
}
