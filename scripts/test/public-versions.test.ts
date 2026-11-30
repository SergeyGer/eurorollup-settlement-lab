import { describe, expect, it } from "vitest";
import {
  findMediaLinks,
  firstCurrentMediaLink,
  isArchiveSection,
  publishedReleaseClaim,
  staleMediaLinks,
} from "../lib/public-versions.js";

const CURRENT = "v1.2.0";
const staleButReachable = `# Release film

- [MP4](https://github.com/SergeyGer/eurorollup-settlement-lab/releases/download/v1.1.0/eurollup-release-film-1.1.0.mp4)
- [Captions](https://github.com/SergeyGer/eurorollup-settlement-lab/releases/download/v1.1.0/release-film.vtt)
- [Current](https://github.com/SergeyGer/eurorollup-settlement-lab/releases/download/v1.2.0/release-film.mp4)
`;

describe("PUB-03 version consistency detector", () => {
  it("finds film media links and ignores non-media assets", () => {
    const text = `${staleButReachable}
- [Matrix](https://github.com/SergeyGer/eurorollup-settlement-lab/releases/download/v1.0.0/release-checks.json)
`;
    const links = findMediaLinks(text);
    expect(links.map((link) => `${link.tag}/${link.asset}`)).toEqual([
      "v1.1.0/eurollup-release-film-1.1.0.mp4",
      "v1.1.0/release-film.vtt",
      "v1.2.0/release-film.mp4",
    ]);
    expect(links[0]!.line).toBe(3);
  });

  it("flags reachable-but-stale current-intent media links", () => {
    const stale = staleMediaLinks(staleButReachable, CURRENT);
    expect(stale.map((link) => link.tag)).toEqual(["v1.1.0", "v1.1.0"]);
  });

  it("allows older cuts in archive and earlier-cut sections", () => {
    const text = `${staleButReachable}
## Archive of earlier cuts

- [v1.1.0 cut](https://github.com/SergeyGer/eurorollup-settlement-lab/releases/download/v1.1.0/eurollup-release-film-1.1.0.mp4)
`;
    expect(staleMediaLinks(text, CURRENT).map((link) => link.tag)).toEqual(["v1.1.0", "v1.1.0"]);
    expect(isArchiveSection("Archive of earlier cuts")).toBe(true);
    expect(isArchiveSection("Watch the current film")).toBe(false);
    const archiveOnly = `# Release film\n\n## Archive of earlier cuts\n\n- [v1.1.0 cut](https://github.com/SergeyGer/eurorollup-settlement-lab/releases/download/v1.1.0/eurollup-release-film-1.1.0.mp4)\n`;
    expect(staleMediaLinks(archiveOnly, CURRENT)).toEqual([]);
  });

  it("uses the first current-intent media link for the primary destination", () => {
    expect(firstCurrentMediaLink(staleButReachable)?.tag).toBe("v1.1.0");
    const text = `# Release film\n\n## Archive of earlier cuts\n\n- [v1.0.0](https://github.com/SergeyGer/eurorollup-settlement-lab/releases/download/v1.0.0/eurollup-release-film-1.0.0.mp4)\n`;
    expect(firstCurrentMediaLink(text)).toBeNull();
  });

  it("reads the published release claim", () => {
    expect(publishedReleaseClaim("Release **1.1.0** is published (presentation update).")).toBe("1.1.0");
    expect(publishedReleaseClaim("Release v1.2.0 is published.")).toBe("1.2.0");
    expect(publishedReleaseClaim("no claim here")).toBeNull();
  });
});
