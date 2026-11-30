# S31 verification: AI-01 frozen held-out evaluation (incomplete — blocked on local model capacity)

**Status: not claimed as passed.** The frozen held-out dataset, label audit, duplicate/near-
paraphrase check, failure-behaviour tests and unchanged-state checks are complete, but the
genuine local Ollama models on this CPU-only host cannot meet the AI-01 category thresholds
under the product settings. The failed attempts are retained rather than hidden.

## Frozen dataset and review

- `fixtures/policy-lab/ai01-held-out.json` is now the fresh `2.0.0` set (40 previously unused
  prompts), with the earlier `1.1.0` pilot retained as regression data in
  `fixtures/policy-lab/ai01-regression-pilot-1.1.0.json` and `evidence/s31/pilot/`. The
  original 1.1.0 text was: 40 previously unused prompts
  (20 valid, 10 incomplete, 10 unsupported), separate from the existing 40-prompt regression
  suite. The valid set varies syntax/weekday/supported whole-minute UTC values, includes the
  Friday 16:00 → 15:00 case and times written in words.
- `evidence/s31/frozen.json`: dataset, question and answer digests, frozen before the
  acceptance evaluation; unchanged after it.
- `evidence/s31/review.json`: maintainer label audit (structure, supported operation/asset/
  weekdays, 20/10/10 mix). Limitation recorded: an external independent human reviewer was
  not available in this environment.
- `evidence/s31/eval.json`: duplicate/near-paraphrase pairs against the existing suite: **0**
  (threshold 0.72; dataset 1.0.0 had two pairs found by the pre-evaluation audit and was
  corrected to 1.1.0 before the acceptance run).

## Genuine local model attempts

All evaluation prompts were sent through the genuine local Ollama adapter with the product
prompt template (`p01-live-v10`), temperature 0, seed 42 and retry policy 2. No mock or
recorded answers were used for the held-out evaluation.

| Model | Operator deadline | Valid (≥18/20) | Incomplete (10/10) | Unsupported (10/10) | Outcome |
| --- | --- | --- | --- | --- | --- |
| qwen3:4b | 15 s (product) | — | — | — | every prompt timed out |
| qwen3:4b | 300 s | 19/20 | 3/10 | 9/10 | failed thresholds |
| qwen2.5:7b | 180 s | 19/20 | 6/10 | 9/10 | failed thresholds |
| gemma2:2b | 60 s | 20/20 | 1/10 | 3/10 | failed thresholds |
| qwen3:1.7b | 60 s | 19/20 | 3/10 | 3/10 | failed thresholds |
| qwen2.5:7b (fresh 2.0.0 set) | 180 s | 19/20 | 6/10 | 8/10 | failed thresholds |

Raw attempt logs and the best complete report are in `evidence/s31/attempts/`; the status
record with the blocking condition and user actions is `evidence/s31/status.json`.

## What does pass

- `evidence/s31/failure-cases.json`: model unavailable / timeout / invalid structured output
  return 503 with the corresponding codes and retry guidance; recorded and manual alternatives
  remain usable (201); a stale revision after an edit is rejected with 409 `STALE_REVISION`.
- Inference-disabled recorded P01 replay passes (`pnpm policy:replay -- --check`) and the
  reviewed P01 comparison digest is preserved.
- The scenario simulation leaves the live order journal, active policy and wallet state
  unchanged.
- All 40 inputs remain in the denominators; category accuracy and latency distributions are
  reported separately from deterministic replay; mock usage is confined to the failure tests.

## Blocking condition and user actions

The CPU-only host cannot run the product model within the product 15 s deadline; models that
finish within an operator deadline miss the strict incomplete/unsupported thresholds. This is
reported honestly rather than substituting recorded answers.

Requested actions:

1. Provide a faster local model host/GPU so qwen3:4b can complete within the product deadline,
   or approve a documented operator deadline/model substitution for the AI-01 gate.
2. Optionally review the frozen labels as an independent human reviewer.

The 1.1.0 pilot set is retained as regression data; the fresh 2.0.0 set was authored and frozen
before its own evaluation as a new generalisation claim, with the disclosed caveat that its
category patterns were informed by the specification and the pilot experience. The AI-01 issue
remains open; no gate is marked as passed.
