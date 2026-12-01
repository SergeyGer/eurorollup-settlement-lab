# Public release

The public replay is served from GitHub Pages and the downloadable evidence package
is attached to the GitHub Release.

## Public replay

<https://sergeyger.github.io/eurorollup-settlement-lab/>

The replay is a static build of the browser application. It needs no wallet, model
key or API: the recorded settlement, the Policy Lab comparison, the eligibility
policy matrix, the sponsored account receipts and the economics/operations views
run against frozen fixtures. The local API lab is the only view that expects a
running local API.

The Pages workflow (`.github/workflows/pages.yml`) builds the web app with the
project-site base path and deploys `apps/web/dist` on every push to `main`.

## Release film

The required 60-second English-narrated film is available in the replay **Release film**
view and attached to the GitHub Release as `release-film.mp4` (current v1.2.1 re-cut). Captions (`media/film/release-film.vtt`, a separate track that starts off),
the verbatim transcript (`media/film/release-film-transcript.md`) and the frame/audio
check record (`media/film/film-metadata.json`) are published with checksums.

![Owner-approved social preview](../../media/social-preview/approved-1280x640.png)

The film is re-cut for `v1.2.1` from the tested UI: it holds the G01 allocated state through
frame 659, makes the F-1530 quantities legible through the 44–55 s hold and shows the inline
comparison evidence summary before 55 s. See
[`../verification/s27-film-media-acceptance.md`](../verification/s27-film-media-acceptance.md).

`v1.3.0` is withheld: the engineering remediation and Native Windows portability are
complete, but AI-01's genuine product-model acceptance run was not performed because no
suitable GPU host is available. `v1.2.1` remains the public release; see
[`../verification/s32-handover.md`](../verification/s32-handover.md).

## Release attestation

`evidence/release-attestation.json` records the v1.0.0 tag commit, the build commit, the
four evidence/metadata files that differ between them and the archive/film digests;
`evidence/release-attestation-v1.1.0.json` records the same relationship for the
presentation release (`v1.1.0` over build commit `3af773e`), and
`evidence/release-attestation-v1.2.1.json` records the public presentation remediation
(`v1.2.1` over the release-code commit `438968b`; the re-cut film is recorded with its own
build commit). The archive is explicitly marked `exactTaggedTree: false` because it was built
from the release-code commit, not from the tagged tree. Verify a specific record with
`RELEASE_ATTESTATION_IN=evidence/release-attestation-v1.2.1.json pnpm release:attest:verify`
(the default `pnpm release:attest:verify` verifies the v1.0.0 record and also runs in CI).

## Downloadable package

`pnpm release:package` builds a deterministic source archive of the release commit
with a `MANIFEST.json` that lists SHA-256 and byte size for every file. The builder
re-extracts the archive and verifies every manifest entry before writing
`evidence/a08/release-package.json`. The archive is attached to the GitHub Release.

## Public verification (A08)

`pnpm a08:public-check` performs the A08 public-release checks without
authentication:

1. fetches the public replay URL (HTTP status and content markers);
2. opens every browser view in a clean Playwright context, captures console/page
   errors and screenshots;
3. runs representative documented quickstart commands;
4. tests the public links (repository, wiki, releases);
5. extracts and verifies the downloadable package against its manifest.

The result is `evidence/a08/public-release.json`, verified offline by
`pnpm a08:verify` (also part of the release-check matrix). A08 stays pending until
the S10 film exists; the public parts are recorded as passed in the meantime.

## Final release

`v0.9.0` is the public replay and release-packaging step. The final `v1.0.0`
requires A08 on its commit, including the film frame and narration checks.

## Public presentation release (v1.2.1)

`v1.2.1` publishes the verified public presentation remediation: README/Wiki navigation,
direct addressable public views, version consistency and stale-link guard, the inline Policy
Lab comparison evidence summary and the re-cut 60-second film. The release notes carry the
gate table; physical-device playback is an owner-accepted mobile-emulation alternative with
the limitation recorded. Current media and release references are declared in
`docs/release/current.json`; the release assets are verified with `pnpm check:public-versions`
after publication. Release notes: [`v1.2.1-release-notes.md`](v1.2.1-release-notes.md).
