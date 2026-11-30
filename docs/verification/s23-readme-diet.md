# S23 verification: README diet and content relocation (PUB-01)

The main README is now a short intended-journey page. Long examples, command inventories,
component material and release history were moved to the authoritative Wiki/repository
destinations, preserving commands and filenames.

## Before / after

| Item | Reviewed README | This revision |
| --- | --- | --- |
| Lines | 329 | 68 |
| Long-form sections in README | 11 | 0 |
| First-click row | Watch film, Try replay, Run cutoff, Verify receipt, Wiki | Watch film, Try G01 portfolio, Run P01 cutoff, Verify receipt, Wiki |
| Documentation map | absent | table delegating every long-form area |
| CI guard | none | `pnpm check:readme` |

## Link-to-destination table

| Source material | Authoritative reader destination |
| --- | --- |
| G01/P01 examples, portfolio states, calendars | [Wiki Fixtures](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki/Fixtures) (tagged fixture file links) and [Wiki Policy Lab](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki/Policy-Lab) |
| Setup, aliases, technical walkthroughs and commands | [Wiki Development-Setup](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki/Development-Setup); executable code and schemas stay in the repository |
| Architecture, components and reader journeys | [Wiki Architecture](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki/Architecture) and `docs/architecture/` |
| Partner API, SDK and generated OpenAPI | [Wiki Partner API](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki/Partner-API), `docs/api/partner-api.md`, `docs/api/openapi.json` |
| Rollup devnet, bridge and consensus-lane evidence | [Wiki Rollup Devnet](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki/Rollup-Devnet) and `docs/verification/` |
| Release-by-release development history | [Wiki Releases](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki/Releases), [Wiki Roadmap](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki/Roadmap) and `CHANGELOG.md` |
| Current video and earlier cuts | [Wiki Release Film](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki/Release-Film) (current player first, MP4/VTT/transcript, earlier cuts labelled by tag) |
| Evidence formats, verification commands and gate records | [Wiki Evidence and Verification](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki/Evidence-and-Verification) and `docs/verification/` |
| Replay preview, Local API lab and Policy Lab screens | [Wiki Public Replay](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki/Public-Replay) and [Wiki Policy Lab](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki/Policy-Lab) |

## Wiki revision tested

The relocated content was pushed to the Wiki repository at revision
`5e758cd` (PUB-01 relocation commit). The repository-side guard is `pnpm check:readme`,
which fails when a required first-click element is missing, when the README grows back
past 120 lines, when a long section returns to the README, or when this move map is absent
from the tree. The guard runs in CI.

## Acceptance

- The README keeps the purpose, clickable C2 poster, Watch film, Try portfolio, Run cutoff
  experiment, Verify a receipt, Wiki, minimal quick start, verification commands, licence
  and synthetic-data notice.
- No long-form content was deleted: every moved area has a destination above, and the Wiki
  receives the relocated details.
- Commands and filenames are preserved; executable code and schemas remain in the
  repository.
- Documentation is English and records no current calendar dates.
