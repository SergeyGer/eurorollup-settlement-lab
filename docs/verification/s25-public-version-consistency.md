# S25 verification: public version consistency and the stale-link guard (PUB-03)

A single declared current release/media reference now drives the repository navigation, the
web player and the public Wiki checks. The first Wiki film link no longer points at `v1.0.0`,
and a guard fails when a current-intent destination points at an older tag **even though the
older URL still returns HTTP 200**.

## Declared reference

`docs/release/current.json` declares the current tag, release URL, public replay URL, the four
first-click entry points, the current media URLs (MP4, VTT, transcript, metadata, poster) and
the Wiki pages that must stay aligned. The web player imports this file for its MP4 URL
instead of hard-coding a release tag.

| Reference | Value |
| --- | --- |
| Current release | `v1.2.0` |
| Release page | `https://github.com/SergeyGer/eurorollup-settlement-lab/releases/tag/v1.2.0` |
| Media source tag | `v1.1.0` (carried unchanged; published under `v1.2.0`) |
| Public replay | `https://sergeyger.github.io/eurorollup-settlement-lab/` |
| First clicks | film, G01 portfolio, P01 Policy Lab, G01-SPOT-01 receipt |

## Aligned surfaces

| Surface | Alignment |
| --- | --- |
| README | Names the current tag and tag URL; all four first-click links equal the declared entry points; no stale film media link. |
| Wiki Home | Current release `v1.2.0`, remediation status and link to the new Status page. |
| Wiki Status | New page: current release, matrix/acceptance state, active remediation, historical releases. |
| Wiki Release-Film | Current-player-first media links under `v1.2.0`; the duplicate stale Watch section was removed; older cuts are labelled in the archive section. |
| Wiki Public-Replay | States the current release and current A08 status. |
| Wiki Release-Verification | A08 wording aligned to the current release; current matrix link. |
| Wiki Roadmap | Current release and active remediation programme. |
| Wiki Evidence and Verification | Media evidence wording points at the declared current reference. |
| Web player | Imports `docs/release/current.json`; no hard-coded old download URL. |

Tested Wiki revision: `a48823e` (PUB-03 alignment commit).

## Stale-but-reachable guard

`pnpm check:public-versions` reads the Wiki through a shallow clone of the public Wiki
repository (the revision readers actually see) and checks every mapped page. For each
release-download link to a current media asset:

- if it appears **outside** an archive/earlier/historical section and its tag differs from
  the declared current tag, the guard fails;
- the stale target is probed and recorded with its HTTP status, so a successful HTTP 200 on
  the old asset is explicitly reported as a stale-but-reachable failure;
- archive sections may link older cuts; they are labelled by release tag.

The guard also verifies the README current tag/URL/entry points, the web player source, and
probes the public release page, current media assets, film player and public replay. Unit
tests cover the detector, including an old film name (`eurollup-release-film-1.1.0.mp4`)
that would still resolve.

## Evidence

- `evidence/s25/public-versions.json` — 29/29 checks passed, 6 Wiki pages, tested Wiki
  revision, 6 public probes.
- Browser walkthrough screenshots from PUB-02 remain at `docs/media/s24-*` (README first
  screen and Wiki film page) and are part of the same public navigation acceptance.
- Commands: `pnpm check:public-versions` (public/Wiki guard), `pnpm s25:verify` (offline
  evidence verification; both in CI). The release-check matrix includes `s25-verify`.

## Recorded limitations

- The Wiki guard requires network access to the public Wiki repository; the offline verifier
  checks the committed record instead.
- External pages can change after a release; the guard is intended to run on the release
  candidate and in CI so drift is caught before publication.
