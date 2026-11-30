# S28 verification: sponsored order to L1 blob trace (TRACE-01)

One sponsored G01 spot purchase was executed on the consensus-backed, blob-enabled
development lane and followed all the way from the partner-SDK order to the covering L1
finality. The committed pack is `evidence/s28/trace-pack.json`; the read-only public
recording is the **Order trace** view (`?view=trace`) and the API returns it for the same run.

## The traced run

| Join | Recorded value |
| --- | --- |
| SDK order / run | `order_c64b57dc-…` (created through `POST /v1/quotes` + `POST /v1/orders` with an idempotency key) |
| Onchain order id | `keccak256("s28-trace:" + sdkOrderId)`, single-use in the order-entry gateway |
| EntryPoint userOp | one sponsored operation (`UserOperationEvent.success = true`) |
| Business event | `OrderSettled(orderId, investor, SPOT_BUY, 200000000, 100000000000000000)` with its block-global log index |
| Canonical L2 block | block 865, hash `0xafb790d3…` |
| L1 blob | successful type-3 transaction `0xc6b2b6a3…` to the batch inbox at L1 block 304 |
| Beacon | slot 305; the beacon block's execution payload hash matches the blob block; the versioned hash is recomputed from the recorded KZG commitment and matches the blob transaction |
| L1 finality | finalized block 311 covers the blob block; beacon finality checkpoint recorded |
| Independent deriving node | separate op-reth + op-node pair derives the same canonical L2 block hash |

## Verification checks

- **Independent deriving verifier**: a second op-reth/op-node pair starts from the committed
  lane configs, derives from the same L1 blobs and reproduces the exact activity block hash.
  Batch membership is recorded as this reproducible derivation procedure plus the single blob
  candidate between submission and the safe-head L1 origin; direct channel/frame decoding is
  listed as a limitation in the pack rather than claimed.
- **Exact-canonical-hash balances**: reads use EIP-1898 `blockHash` with a canonical-hash
  re-check (number fallback only after the check). All six account/asset checks match:
  investor `799.95 dEUR` + `0.1 tWETH`, dealer `0.9 tWETH`, fee recipient `€0.05`.
- **Manifest**: section digests (`order`, `execution`, `l2Block`, `rollup`, `verification`) and
  the pack digest are recomputable from the committed JSON; contract ABI and lane config
  digests are included. Offline verifier: `pnpm s28:verify` (CI and release matrix).
- **API/SDK extension**: `GET /v1/runs/{runId}/evidence` returns the settlement evidence with
  the `trace` section for this run; `GET /v1/traces/{runId}` returns the pack on its own;
  the SDK exposes `getRunEvidence()` and `getTrace()`. Unrelated runs return 404 with
  `TRACE_NOT_FOUND`.
- **Public read-only recording**: the static replay bundles the committed pack at
  `?view=trace`, shows every join and the verification badges, opens the JSON download, keeps
  the direct URL across reloads and has no 390 px overflow. Browser evidence:
  `evidence/s28/trace-view.json`; screenshots `docs/media/s28-trace-view*.png`.

## Reproduce on the lane

```bash
NET01_ENCLAVE=net01t docker_or_kurtosis_up   # see devnet/net01/README.md
NET01_PARAMS_FILE=devnet/net01/network-params.trace.yaml bash devnet/net01/run.sh
NET01_ENCLAVE=net01t pnpm s28:trace    # capture the pack from a fresh sponsored order
pnpm s28:capture                       # read-only trace view browser evidence
pnpm s28:verify                        # offline verification (no lane needed)
```

The trace-lane parameters pin the verified S19 client set (lighthouse/geth, blob DA) with the
package-default OP runtime versions and the op-deployer v0.4.2 / op-contracts v4.0.0 pair.

## Limitations (also recorded in the pack)

- Batch/blob membership is verified by reproducible derivation, not by decoding the channel
  frames directly.
- The lane is a local minimal-preset consensus network; timestamps are test-lane values.
- The SDK order (business journal) and the onchain sponsored fill are joined by the recorded
  deterministic mapping; both carry the same €200 / €0.1 tWETH G01 quantities.
