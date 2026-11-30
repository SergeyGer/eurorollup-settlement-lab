# S27 verification: remediation film recut and media acceptance (FILM-01)

The 60-second film was recomposed from clean screens of the tested release build against the
remediation timeline, then the exported MP4 was decoded and checked. The English voiceover and
verbatim VTT are carried as the edit reference; the picture timeline changed so the reserved /
allocated state, the F-1530 quantities and the inline evidence summary are visible while they
are narrated.

## Timeline and measured holds

| Frames | Time | Picture | Measured hold |
| --- | --- | --- | --- |
| 0–149 | 00–05 s | approved C2 artwork opening | static card |
| 150–419 | 05–14 s | €1,000 → €200 buy at €2,000 · €0.05 fee · €799.95 spendable · 0.100000 tWETH | 270 frames |
| 420–539 | 14–18 s | €300 pending · €499.95 spendable | 120 frames |
| 540–659 | 18–22 s | 3.125000 eFUND · €0 reserved · €499.95 spendable (held through frame 659) | 120 frames |
| 660–829 | 22–27.7 s | English question and source of the recorded proposal | 170 frames |
| 830–989 | 27.7–33 s | single typed 16:00 → 15:00 UTC change with its source | 160 frames |
| 990–1119 | 33–37.3 s | human confirmation once on the visible revision | 130 frames |
| 1120–1319 | 37.3–44 s | both order rows, F-1530 selected; Friday 3.125000 → Monday 3.000000 | 200 frames |
| 1320–1449 | 44–48.3 s | 1 of 2 affected · €300 extra reserved · 72 h · F-1530 quantities | 130 frames |
| 1450–1649 | 48.3–55 s | inline comparison evidence summary | 200 frames |
| 1650–1799 | 55–60 s | full-frame end card with the repository address | 150 frames |

Decoded frames at 600, 659, 1320, 1409, 1449, 1450, 1649, 1650 and the other required indices
were extracted from the final MP4 and compared with their captured sources; all 24 inspected
frames exceed SSIM 0.95, and the four business holds above were measured on decoded frames.

## Media properties

| Property | Measured |
| --- | --- |
| Duration | exactly 60.000 s |
| Frames | 1800 at constant 30 fps |
| Picture | 1920×1080 H.264 |
| Audio | AAC 48 kHz stereo |
| Voiceover | −15.9 LUFS integrated, true peak −2.2 dBFS (carried narration) |
| Captions | separate English WebVTT, 7 cues at 5/14/22/33/44/55/60 s; no burned-in text |
| Transcript | 131-word verbatim transcript |
| Export digest | `eb782375…` (recorded in `media/film/film-metadata.json` and the evidence) |

Stills: `evidence/s27/frames/frame-*.jpg` (24 decoded frames); sources:
`evidence/s27/sources/*.jpg`. Frame index: `media/film/frame-index.json`.

## Captions and player

- Captions are a separate WebVTT track and start off in the player.
- The fast automated decode/seek test is retained on a local VP9 transcode (the bundled
  headless Chromium cannot decode H.264): duration 60 s, seek to 45 s, captions toggle
  showing → hidden, recorded in `evidence/s27/film.json`.
- The published H.264 file's frame/audio properties are validated with ffprobe.

## Physical-device playback — owner-accepted alternative

A **physical phone playback and listening pass was not executed** in this automated
environment, and the owner has confirmed that a physical device is not available for this
acceptance. The owner decision and the recorded limitation are in `evidence/s27/film.json` and
`media/film/film-metadata.json`:

- accepted alternative: mobile-emulation Chromium at 390 px with the VP9 fast decode/seek test
  (duration 60 s, seek to 45 s, captions off by default then show/hide) plus ffprobe
  validation of the published H.264 file;
- limitation: physical playback and speaker listening remain unmeasured and are **not**
  claimed as passed;
- decision: owner-accepted fallback for `v1.2.1`.

## Acceptance status

- Frame layout, holds, captions, audio properties, export digest and automated phone-emulation
  playback: **11/11 automated checks passed** (`pnpm s27:verify`).
- Physical-device playback/listening: **accepted alternative with a recorded limitation**
  (owner decision). The release-page gate table shows the qualification and the limitation
  side by side.
- A capture log or a successful click is not treated as screen-time evidence; the holds are
  measured on decoded frames of the exported MP4.

## Committed evidence

- `evidence/s27/film.json` (checks, frame index, SSIM values, holds, audio/VTT, playback,
  real-device status).
- `media/film/release-film.mp4` (gitignored; attached to the release), `film-metadata.json`,
  `frame-index.json`, `checksums.txt`, `release-film.vtt`, `release-film-transcript.md`.
- Verification record: this page; offline verifier: `pnpm s27:verify` (CI and the
  release-check matrix).
