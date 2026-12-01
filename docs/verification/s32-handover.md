# S32 handover: release evidence and sign-off (release withheld)

The handover record is `evidence/s32/handover.json` for candidate commit `94d261b` (current
published release remains `v1.2.1`). The `v1.3.0` release is **not published**: one shipping gate
(AI-01 policy evaluation) is incomplete and the native-Windows portability exercise is pending.
The release decision is recorded as **withheld**, not claimed as passed.

## Gate table

| Gate | Disposition | Recorded evidence |
| --- | --- | --- |
| Public entry points (README/Wiki, destination table, clean-session screenshots, release URLs) | qualified | PUB-01/02/03: direct destinations, 9 browser checks / 7 screenshots, v1.2.1 declaration, 29/29 consistency, 6 public probes (`evidence/s24`, `evidence/s25`). |
| Film and UI (MP4/VTT/transcript/digest/frame index/stills) | qualified with recorded owner limitation | FILM-01 automated 11/11 (1800 frames, 60.000 s, H.264/AAC, 24 decoded frames SSIM ≥0.95, four holds, captions off by default); physical-phone playback/listening was not measured and the owner accepted the mobile-emulation fallback, shown on the release page (`evidence/s27`). |
| Order trace (versioned SDK/API export, canonical observations, T1–T6) | qualified | Sponsored order → EntryPoint → `OrderSettled` → L2 block → blob → beacon slot, independent deriving verifier match; T1–T6 + recovery 7/7; five negative controls rejected with first failing fields (`evidence/s28`, `evidence/s29`). |
| Cost and latency (paired workload, six raw runs, rebuild, selection) | qualified | Contract-backed 200-order runs: p95 29 878 ms / 29 911 ms (nearest-rank, n=600 each); mean L1 wei per success 20.995e12 / 15.110e12; corrected 12-block selection, changed from the historical four-block baseline; tables rebuild from the six raw files (`evidence/s30`). |
| Policy evaluation (frozen set, 40 labelled results, thresholds) | **incomplete** | AI-01 not passed: held-out set 2.0.0 with genuine qwen2.5:7b at 180 s operator deadline gave 19/20 valid, 6/10 incomplete, 8/10 unsupported (thresholds 18/20, 10/10, 10/10). The product model cannot complete within the 15 s product deadline on this CPU-only host. Failure behaviour, stale revision, inference-disabled P01 replay and unchanged journal/policy/wallet state pass (`evidence/s31`). |
| Portability (Linux and native Windows checkout, LF hashed text, binary media) | qualified | Linux checkout: 0 CRLF/mixed offenders and byte-identical hashed evidence under an autocrlf simulation. Native Windows: real GitHub Actions `windows-latest` run executed type checking, tests, build, G01/P01 replays, policy verification, contract tests, OpenAPI/README guards, FILM-01/TRACE-01/acceptance/benchmark verifiers, benchmark rebuild and line-endings check — all successful (`evidence/s32/windows-portability.json`). |
| Deferred user study (five-person usability pilot) | qualified | Owner-approved deferral remains visible; published script and accessibility checklist are the fallback (`docs/verification/s12-*`). |

## Maintainer checklist

Run on the candidate revision in local synthetic-fixture / controlled-lane evidence-checkout mode:

- **26/26 checks passed**: typecheck, 231 tests, web build, G01/P01 replay, policy verify,
  OpenAPI, README guard, contract tests, evidence verifiers S15–S30, release checks,
  release-attestation verify and the line-endings/portability check.
- Commands, exit codes, durations and output tails are stored per command in
  `evidence/s32/handover.json` under `maintainerChecklist`.

## Release decision and blockers

`releaseDecision: withheld` — `v1.3.0` is not tagged or published. The only remaining blocker is:

**AI-01 acceptance run was not performed: no suitable GPU host.** The final frozen set 3.0.0,
blind label review performed by an AI subagent (40/40 label agreement; not an independent human reviewer), product adapter guardrails in the visitor
path and failure behaviour are complete. The owner has no GPU-host access, paid rental is not
approved, and no suitable free/authorized GPU runner is available in this session. The product
model qwen3:4b cannot meet the 15 s product deadline on this CPU-only host, and no CPU rerun or
threshold change is requested. The run is deferred until a suitable host exists; v1.3.0 stays
withheld and v1.2.1 remains the public version. Native Windows portability is qualified by the
real `windows-latest` run; the deferred five-person usability pilot remains visible and
separate from the shipping gates.

The deferred five-person usability pilot remains visible and separate from the shipping gates.
