# S26 verification: inline Policy Lab comparison evidence summary (UI-01)

The Policy Lab result now opens a focused inline summary for the selected comparison before
any download. It shows the deterministic comparison identifier, the P01 source, the affected
order, both quantities, the comparison/pack digests and the actual verification result against
the committed CLI evidence.

## What the summary shows

| Field | Reference recorded run |
| --- | --- |
| Comparison ID (offline deterministic run) | `e983c7c3a4b0…` — the pack comparison digest |
| Source | P01 v1.0.0 · Recorded proposal · revision 1 · fixture digest `bf486c0f…` |
| Verification | **VERIFIED** — browser comparison digest equals the committed CLI pack digest |
| Affected order | `P01-F-1530` (derived from `changedOrderIds` on the reference run) |
| Baseline quantity | Friday 2026-11-20 · 3.125000 eFUND |
| Candidate quantity | Monday 2026-11-23 · 3.000000 eFUND |
| Reserved at Friday close | EUR 300.00 |
| Digests | comparison `e983c7c3…`, pack `af9c00a8…` |
| Download | `Download JSON` inside the summary, exporting exactly the displayed focused evidence |

The affected row is derived from the computed comparison (changed order ids first, then the
first dealing-date change, then the first order), so other inputs derive their own affected
row rather than hard-coding F-1530. Every order row has an `Evidence` button that opens the
summary focused on that order.

## Keyboard and viewport

- The summary trigger is a native button with `aria-expanded`/`aria-controls`.
- Enter opens the summary and moves focus into the focused panel; Escape closes it and returns
  focus to the trigger.
- The summary renders at a 390 px viewport with no horizontal overflow; long digests wrap and
  the narrow-width tables stay inside the viewport.

## Evidence

`pnpm s26:capture` builds the replay, serves the static build locally and records
`evidence/s26/policy-evidence.json`:

- 10/10 browser checks passed: summary opens, comparison ID deterministic, F-1530 affected,
  both quantities, VERIFIED, source/revision, JSON download content, keyboard open/Escape with
  focus return, row-level order selection, 390 px viewport;
- screenshots: `docs/media/s26-policy-evidence.png` (desktop) and
  `docs/media/s26-policy-evidence-phone.png` (390 px), SHA-256 recorded;
- downloaded JSON sample is stored in the record.

`pnpm s26:verify` checks the record offline (also in CI and the release-check matrix).
Unit tests for the affected-order derivation and order selection live in
`apps/web/test/policy-evidence.test.ts`.

Tested Wiki revision: `b7b066a` (Policy Lab inline evidence section). The screenshot is shown
on the Wiki Policy Lab page.

## Acceptance

- The reference run selects F-1530 and shows Friday 3.125000 → Monday 3.000000 with EUR 300
  extra reserved and 1 of 2 orders affected.
- Other inputs derive the affected row from the computed result.
- Keyboard activation/focus return and the 390 px viewport are verified in the browser.
- Download JSON sits inside the summary and contains exactly the focused evidence.
- No proposal or model prose is treated as a computed result; the summary labels the
  deterministic simulation explicitly.

## Recorded limitations

- The browser evidence runs against the local static build; the public deployment is covered
  by the A08 public checks.
- Offline replay exposes the deterministic comparison identifier; it is not a server run id.
