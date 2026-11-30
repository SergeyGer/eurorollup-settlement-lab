# S30 verification: contract-backed per-order unsafe-to-safe benchmark (BENCH-01)

The corrected benchmark is `evidence/s30/benchmark.json`; six raw run files are under
`evidence/s30/raw/`, the machine-readable per-order table is `evidence/s30/samples.jsonl`, and
`evidence/s30/rebuilt.json` proves the tables can be rebuilt from the raw files alone. Offline
verifier: **`pnpm s30:verify`**; rebuild: **`pnpm s30:rebuild`** (CI and release matrix).

## What was corrected from the S21 experiment

| Flawed S21 measurement | Corrected S30 measurement |
| --- | --- |
| Latency = shared end-of-run safe timestamp − order submission | Per-order latency = **first observed safe-chain time of the order block hash − first observed unsafe-chain time of the same hash** |
| Head height used to infer inclusion | Every order is correlated by its exact L2 block hash on both chains; replaced/absent hashes are classified as orphaned/unobserved instead of being counted |
| Simple ETH transfers | **200 contract-backed G01 settlement calls per run** (`RetailOrderEntry.submitSpotOrder`: €200 dEUR, €0.05 fee, 0.1 tWETH) |
| Six seeds but no retained per-order observation history | Raw poll history (200 ms cadence) with monotonic and UTC timestamps, wave send times, realized schedule deviations and per-order submission/unsafe/safe observations |
| Ambiguous denominator | Successful eligible order count disclosed per run and per setting; failed/reverted/orphaned/unobserved orders remain visible and excluded from the percentile |

## Controls

- One 200-order fixture, 10 waves of 20, 100 ms intended wave spacing, identical logical payload
  in every run; seeds `3000401–3000403` (4-block setting) and `3001201–3001203` (12-block).
- Three repetitions per op-batcher maximum channel duration, 20 L1-block segments per run;
  fresh investor/dealer state and isolated order ids per run; same deployment, DA mode
  (calldata), fee inputs, L1/L2 clients and 200 ms observation cadence.
- p50/p95 are nearest-rank over successful eligible samples within each setting
  (`rank = ceil(p/100 × n)`), denominator disclosed.

## Per-run results

| Run | Channel blocks | Successful | p50 | p95 | L1 cost per success (wei) |
| --- | --- | --- | --- | --- | --- |
| D4-R1 | 4 | 200 / 200 | 23 739 ms | 29 699 ms | 20 292 700 028 409 |
| D4-R2 | 4 | 200 / 200 | 25 743 ms | 29 878 ms | 21 404 600 029 966 |
| D4-R3 | 4 | 200 / 200 | 25 728 ms | 29 888 ms | 21 288 900 029 804 |
| D12-R1 | 12 | 200 / 200 | 23 920 ms | 29 655 ms | 20 287 200 028 402 |
| D12-R2 | 12 | 200 / 200 | 25 802 ms | 29 948 ms | 12 522 400 017 531 |
| D12-R3 | 12 | 200 / 200 | 25 760 ms | 29 847 ms | 12 520 100 017 528 |

Every run has scheduled 200, submitted 200, successful 200, failed 0, orphaned 0,
unobserved 0. The raw files retain all per-order rows, poll history and L1 batch receipts.

## Aggregate and selection

| Setting | Runs | Eligible samples | p50 | p95 | Mean L1 wei per success | p95 ≤ 240 s |
| --- | --- | --- | --- | --- | --- | --- |
| 4 L1 blocks | 3 | 600 | 25 723 ms | **29 878 ms** | 20 995 400 029 393 | yes |
| 12 L1 blocks | 3 | 600 | 25 681 ms | **29 911 ms** | 15 109 900 021 153 | yes |

Both settings qualify. The corrected selection is the **12-block channel duration**: it has the
lower mean L1 cost per successful order (15.1 × 10¹² vs 21.0 × 10¹² wei) with p95 within
0.1% of the four-block setting. This **changes the historical four-block baseline** reported by
the v1.2.0 tag from its 68.544 s / 68.513 s simple-transfer measurements; those remain
described only as historical measurements of the earlier workload. Run-to-run variation is
larger for the 12-block cost (20.3 vs 12.5 × 10¹² wei in its three runs, driven by batch
receipt composition), which is disclosed alongside the mean.

## Timestamps, denominators and recovery

- One monotonic clock per run plus UTC correlation timestamps; observation cadence 200 ms.
- Latency is per order: `safeObservedAt − unsafeObservedAt` for the same block hash.
  Queueing (`unsafe − submitted`) and submission-to-safe (`safe − submitted`) are retained.
- Orders sharing a block share observation times; distinct blocks derive their times from the
  recorded head history. A replacement block would begin a new documented observation; no
  replacement/orphan was observed in these runs, and the raw statuses expose them if present.
- The latency denominator is the 200 successful eligible orders per run; failed, reverted,
  orphaned, unobserved and right-censored rows are counted separately (all zero here).

## Cost scope

L1 batch transaction receipts are collected per run, deduplicated by transaction hash and
reported with actual calldata bytes, batch count, per-run L1 expenditure and integer wei per
successful order. Calldata DA is used throughout; blob gas, L1 fee-market variability and
unrelated traffic are not modelled, and are stated as limitations rather than estimated.

## Reproduce

```bash
pnpm devnet:up            # controlled local OP Stack devnet
pnpm s30:run              # six raw runs, samples table and summary
pnpm s30:rebuild          # rebuild aggregates/selection from the raw files only
pnpm s30:verify           # offline CI verification, no lane needed
pnpm devnet:down
```

The rebuild record (`evidence/s30/rebuilt.json`) contains the raw file digests, recomputed
per-setting tables and the aggregate/samples-table equality checks.
