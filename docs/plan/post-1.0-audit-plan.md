# Post-1.0 audit development plan

The release audit brief expands work after `v1.0.0` into milestone programmes; M7, M8 and M9 are published and M10 is prepared but withheld. The execution
plan is tracked in GitHub Issues; the milestone and dependency map is in the roadmap
tracker issue.

## M7 · Presentation update (`v1.1.0`)

| Step | Issue | Scope |
| --- | --- | --- |
| S11 | [#46](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/46) | Social preview redesign and owner approval (ART-01) |
| S12 | [#47](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/47) | Investor journey UX fixes (UX-01/02/03) and usability pilot |
| S13 | [#48](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/48) | README/Wiki navigation, commands, portability and release attestation (REL-01/02) |
| S14 | [#49](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/49) | Film re-cut, accessible playback and `v1.1.0` |

## M8 · Settlement and protocol infrastructure (`v1.2.0`)

| Step | Issue | Scope |
| --- | --- | --- |
| S15 | [#50](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/50) | SET-01 contract-backed settlement vertical slice |
| S16 | [#51](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/51) | SET-02 onchain eligibility enforcement |
| S17 | [#52](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/52) | SET-03 sponsor the actual order |
| S18 | [#53](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/53) | SET-04 settlement evidence pack |
| S19 | [#54](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/54) | NET-01 consensus-backed lane, blobs and finality |
| S20 | [#55](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/55) | LED-01 canonical reconciliation and reorg recovery |
| S21 | [#56](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/56) | OPS-01/OPS-02 benchmark and authority reconciliation |
| S22 | [#57](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/57) | Independent acceptance and `v1.2.0` |

## Status

- **M7 (`v1.1.0`)** — complete and published: artwork, investor-journey UX, Wiki/README
  navigation, portability/attestation and the re-cut film.
- **M8 (`v1.2.0`)** — complete and published: settlement pack, onchain eligibility, sponsored
  orders, consensus blob lane, ledger reconciliation, operations evidence and the 19-gate
  independent acceptance record.
- **M9 (`v1.2.1`)** — complete and published: public presentation remediation (README/Wiki
  navigation, direct public views, inline evidence, version consistency and the re-cut film with
  decoded media acceptance). The physical-device playback is the owner-accepted
  mobile-emulation alternative with the limitation recorded.
- **M10 (`v1.3.0`, withheld)** — S28 TRACE-01, S29 T1–T6 and S30 BENCH-01 are complete and
  merged; S31 AI-01 has the frozen final set 3.0.0, product adapter and blind label review
  complete, but its genuine product-model acceptance run was **not performed — no suitable
  GPU host** is available and paid rental is not approved. S32 handover is prepared (26/26
  maintainer checks; Native Windows qualified by a real `windows-latest` run) and `v1.3.0`
  is withheld. No CPU rerun, mock substitution or threshold change is used. The 40/40 figure
  in AI-01 is label agreement in the blind review performed by an AI subagent (not an
  independent human reviewer).

## M9 · Public presentation remediation (`v1.2.1`)

| Step | Issue | Scope |
| --- | --- | --- |
| S23 | [#86](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/86) | README diet and Wiki delegation (PUB-01) |
| S24 | [#87](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/87) | Direct addressable public views and first-click destinations (PUB-02) |
| S25 | [#88](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/88) | Version consistency and stale-link guard (PUB-03) |
| S26 | [#89](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/89) | Inline Policy Lab comparison evidence (UI-01) |
| S27 | [#90](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/90) | Film recut and media acceptance (FILM-01) |

## M10 · Trace, benchmark and evaluation remediation (`v1.3.0`, withheld)

| Step | Issue | Scope | Status |
| --- | --- | --- | --- |
| S28 | [#91](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/91) | TRACE-01 sponsored order to L1 blob | complete |
| S29 | [#92](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/92) | T1–T6 acceptance, recovery and cost reporting | complete |
| S30 | [#93](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/93) | BENCH-01 contract-backed per-order benchmark | complete |
| S31 | [#94](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/94) | AI-01 frozen held-out evaluation | acceptance run not performed — no suitable host |
| S32 | [#95](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/95) | Handover, portability and `v1.3.0` | prepared; release withheld |

## Gates and external inputs

- The new artwork enters the README, Wiki and film only after the project owner approves
  an identified revision in [#46](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/46).
- The five-participant usability pilot in [#47](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/47)
  needs real participants and observed outcomes. If sessions are unavailable, the blocked
  pilot is recorded explicitly and the published script plus an automated
  accessibility/checklist pass is reported instead.
- The infrastructure milestone keeps the existing static replay and calldata lane
  available while the consensus-backed lane is built.

## References

- Audit and development brief: `docs/reference/specification.md` covers the original
  release; the post-1.0 brief is attached to the roadmap issue
  [#58](https://github.com/SergeyGer/eurorollup-settlement-lab/issues/58).
- Current release evidence: `evidence/release-checks.json`.
