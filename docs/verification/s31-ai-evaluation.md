# S31 verification: AI-01 frozen held-out evaluation (adapter ready, GPU acceptance pending)

**Status: acceptance run not performed — no suitable host.** Two frozen held-out sets were
used as regression data after their pilot results; the final acceptance set **3.0.0** is frozen
and the product adapter is implemented and exercised through the same visitor path as the
application. The owner has confirmed that no GPU host is available and paid rental is not
approved; a suitable free/authorized GPU runner is not available in this session. The CPU-only
host cannot satisfy the product 15 s/two-attempt configuration, so no CPU rerun or threshold
change is made. The acceptance run is deferred until a suitable host exists; v1.3.0 remains
withheld and v1.2.1 remains the public version.

## Independent blind label review

- A separate AI subagent reviewer with a fresh context received only the 40 questions and the
  specification; it did not read fixtures, evidence, code or labels. Its answers were produced
  before the reference comparison. This is an AI-subagent review, **not an independent human
  reviewer**.
- Result: **40/40 category agreement**, zero field disagreements; review record and the
  ambiguous-discussion notes are in `evidence/s31/blind-review.json`.
- The deliberately ambiguous example **"In Thursday cutoff now 16:05."** was independently
  labelled incomplete: it can be a state report rather than an instruction. The adapter asks
  for the intended new time and never derives a proposed cutoff from it.
- The frozen dataset is `fixtures/policy-lab/ai01-held-out.json` v3.0.0 (20 valid / 10
  incomplete / 10 unsupported). The 1.1.0 and 2.0.0 pilots remain as regression data in
  `fixtures/policy-lab/ai01-regression-pilot-*.json`; no duplicate/near-paraphrase (threshold
  0.72) against the existing suite or either pilot. `evidence/s31/frozen.json` records the
  dataset/question/answer digests before acceptance.

## Product adapter (application path)

`packages/policy-lab/src/live/guardrails.ts` is called by `draftWithLiveModel`, so the API
visitor path (`POST /v1/scenarios/drafts` mode `live`) and the evaluation CLI share it:

- a `proposed` draft is released only when the question unambiguously names exactly one
  supported weekday and one new whole-minute UTC time;
- missing new time, only a previous/current time, a non-UTC timezone, a missing weekday, or an
  ambiguous "now" statement → `clarify`; the run stays disabled and no patch executes;
- explicitly multiple weekdays, recurring/monthly schedules, fixed rules (fee/NAV/eligibility/
  redemption), another asset, a weekend day, or an out-of-range time → `unsupported`;
- an unambiguous question repairs model field drift and records the repair; every raw model
  response, adapter decision and per-attempt timing is retained.

Visitor-path regression tests: `apps/api/test/guardrails.test.ts`; unit tests:
`packages/policy-lab/test/live-guardrails.test.ts`. Adapter replay over recorded model
proposals (`evidence/s31/adapter-regression.json`) shows the qwen2.5:7b pilot would now pass
the strict categories (valid 19/20, incomplete 10/10, unsupported 10/10) even though its raw
proposals were imperfect; this is **not** a substitute for the product-model GPU run.

## Final acceptance run — deferred (no suitable host)

Required command on a short GPU host (not run here):

```bash
OLLAMA_MODEL=qwen3:4b S31_MODEL_TIMEOUT_MS=15000 pnpm s31:acceptance
```

`pnpm s31:acceptance` runs the frozen evaluation, verifies the report, and regenerates the S32
handover. A manual `ai01-gpu-acceptance` GitHub Actions workflow is provided for a self-hosted
GPU runner with Ollama; it uploads `evidence/s31/eval.json` and the regenerated handover without
publishing a release.

Settings: product model qwen3:4b, prompt `p01-live-v10`, temperature 0, seed 42, **15 s per
attempt, max 2 attempts**, all 40 prompts in the denominator, all timeouts included. The
current CPU-only host cannot run this honestly: qwen3:4b needs substantially more than 15 s
per prompt here, and an operator-deadline CPU run would not be the required product run.
Once the GPU run exists, `pnpm s31:verify` checks the report, frozen digests, blind review,
adapter decisions, raw responses, attempt timings, full user latency and thresholds; then S32
handover can be regenerated and v1.3.0 released.

## What already passes

- Failure behaviour: model unavailable/timeout/invalid output → 503 with recorded/manual
  alternatives; stale revision → 409; inference-disabled recorded P01 replay and reviewed P01
  digest pass; live order journal, active policy and wallet state unchanged.
- Existing 40-prompt regression suite and all 246 application/package tests still pass.
