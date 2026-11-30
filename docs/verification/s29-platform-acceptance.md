# S29 verification: platform acceptance T1–T6, recovery and cost reporting

The acceptance record is `evidence/s29/acceptance.json`; it verifies the committed
`evidence/s28/trace-pack.json` and was captured on the running consensus lane. Offline
verifier: **`pnpm s29:verify`** (CI and release matrix).

| Test | What the record proves |
| --- | --- |
| **T1 · Golden order** | €1,000 start → €200 fill at €2,000 → `0.100000 tWETH`, `799.95 dEUR` spendable, `€0.05` business fee; journal and contract base units match at the canonical L2 block. Sponsor native charge (`paymasterDepositDeltaWei`) and beneficiary payment are recorded separately and equal the observed userOp cost. |
| **T2 · One continuous trace** | From the downloaded pack alone: SDK order/run id, EntryPoint userOp, outer transaction, `OrderSettled` event, L2 block, batcher blob and L1 blob. Each join is validated against independent L2/L1 RPC and beacon endpoints; the membership method is the recorded reproducible derivation procedure; an unrelated blob in the same window fails the beacon/versioned-hash relation. |
| **T3 · Duplicate and restart** | The SDK request is retried after a lost response (same idempotency key → original order id); the API process is restarted between submission and receipt indexing with a file-backed DB; the pending outbox resumes, the order fills exactly once, the outbox drains, and duplicate event delivery leaves balances unchanged. |
| **T4 · Canonical anchors** | `logIndex` is resolved by block-global index, emitter and topics online; balances use EIP-1898 exact block-hash reads with canonical re-check; the orphaned-block negative case is refused; the controlled S20 reorg drill remains the separate drill for superseded evidence. |
| **T5 · Meaningful negative tests** | Five isolated copies: fee ±1 base unit with checksum rejection, fee mutation with recomputed manifest hashes, replaced operation hash, swapped blob reference and orphaned block. Every copy is rejected, the first failing field and non-zero exit are recorded; raw tampered copies live in `evidence/s29/negative-tests/`. |
| **T6 · Operating evidence** | Pack digest/size, fixture seeds, tool versions, published commit, read-only replay path `?view=trace`, chain config digests/images, offline verifier output and online verifier output are archived. Fresh execution, offline replay and accelerated/imported results are recorded separately (no accelerated/imported results were used). |
| **Recovery** | Projection rebuild from the canonical event log across the restart, with balances/order state/outbox counts before and after; the controlled S20 reorg remains separate. |
| **Costs** | Observed L2 execution fee, userOp actual gas cost, sponsor payment delta, beneficiary delta; the L1 data fee and blob fee are explicitly unavailable on this lane receipt, and the checks depending on them are stated. |

## Reproduce

```bash
# with the trace lane running (see devnet/net01/run.sh):
NET01_ENCLAVE=net01t pnpm s29:acceptance
pnpm s29:verify        # offline, no lane needed
```

The raw recovery SQLite database is archived at `evidence/s29/work/recovery.sqlite`; the five
tampered pack copies and their result records are under `evidence/s29/negative-tests/`.
