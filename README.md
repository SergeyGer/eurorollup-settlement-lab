# EuroRollup Settlement Lab

An open-source euro settlement sandbox for crypto trades and tokenized fund orders: from fund
order to euro clearing to onchain evidence, with an AI Policy Lab that turns a plain-English
dealing-rule question into a confirmed, replayable comparison.

[Watch the 60-second film](https://sergeyger.github.io/eurorollup-settlement-lab/?view=film) · [Watch the 60-second film on YouTube](https://youtu.be/-QCni3zSvMs) ·
[Try the G01 portfolio](https://sergeyger.github.io/eurorollup-settlement-lab/?view=portfolio&fixture=G01#replay/g01/0) ·
[Run the P01 cutoff experiment](https://sergeyger.github.io/eurorollup-settlement-lab/?view=policy&fixture=P01) ·
[Verify a receipt](https://sergeyger.github.io/eurorollup-settlement-lab/?view=receipt&order=G01-SPOT-01) ·
[Trace a sponsored order](https://sergeyger.github.io/eurorollup-settlement-lab/?view=trace) ·
[Wiki](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki)

[![Owner-approved social preview: a fund order moves through euro clearing to an OP Stack Layer 2 settlement record, with an AI-proposed rule kept for human review](media/social-preview/approved-1280x640.png)](https://sergeyger.github.io/eurorollup-settlement-lab/?view=film)

> **Synthetic data only.** The sandbox uses invented balances, prices, instruments and
> identities. It moves no real funds, serves no real investors, and is not financial, legal or
> regulatory advice.

## What it shows

A crypto purchase has filled while a fund subscription waits for its net asset value. The
sandbox shows when cash becomes an asset, keeps pending cash explicit in its own reservation
bucket, and links every state change to a reproducible receipt. The G01 reference result is
EUR 1,000 → EUR 200 tWETH fill at EUR 2,000 plus the EUR 0.05 fee → EUR 799.95 spendable;
reserving EUR 300 leaves EUR 499.95 spendable, and settlement at NAV 96.00 gives 3.125000 eFUND
with zero reserved. The P01 experiment moves the later order F-1530 from Friday to Monday when
the cutoff moves from 16:00 to 15:00 UTC.

The same journeys run through a typed partner API, a browser ticket, a command-line evidence
verifier and an optional local model that only proposes a typed rule change; the deterministic
engine always recalculates the comparison.

## Start

Requirements: Node.js 22 or newer and pnpm 9 or newer (`corepack enable` provides pnpm).

```bash
pnpm install
pnpm test
pnpm dev
```

The browser views run against frozen fixtures and need no wallet, model key or network. The
Local API lab is the only view that expects `pnpm api` to be running. Every command, alias,
prerequisite and the full repository layout is documented in the
[Wiki Development-Setup](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki/Development-Setup)
page and `package.json`.

Verify a committed evidence pack with `pnpm verify --pack evidence/g01`; verify the release
matrix with `pnpm release:verify`; verify the public surfaces with `pnpm check:sessions`.

## Where the detail lives

| Material | Authoritative destination |
| --- | --- |
| G01/P01 example tables, portfolio states, calendars | [Wiki Fixtures](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki/Fixtures) and [Wiki Policy Lab](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki/Policy-Lab), linking the tagged fixture files |
| Setup, aliases, architecture, API and devnet walkthroughs | [Wiki Development-Setup](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki/Development-Setup), [Wiki Architecture](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki/Architecture), [Wiki Partner API](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki/Partner-API), [Wiki Rollup Devnet](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki/Rollup-Devnet) and `docs/` |
| Release-by-release development history | [Wiki Releases](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki/Releases), [Wiki Roadmap](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki/Roadmap) and [CHANGELOG](CHANGELOG.md) |
| Current film and earlier cuts | [Wiki Release Film](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki/Release-Film); current player first, matching MP4, VTT and transcript, earlier cuts labelled by release tag |
| Evidence formats, verification commands and gate records | [Wiki Evidence and Verification](https://github.com/SergeyGer/eurorollup-settlement-lab/wiki/Evidence-and-Verification) and `docs/verification/` |
| Partner API and generated OpenAPI | [`docs/api/partner-api.md`](docs/api/partner-api.md) and [`docs/api/openapi.json`](docs/api/openapi.json) |

## Status, licence and security

Latest tagged release: [`v1.2.1`](https://github.com/SergeyGer/eurorollup-settlement-lab/releases/tag/v1.2.1);
published versions and evidence are in [Releases](https://github.com/SergeyGer/eurorollup-settlement-lab/releases).
`v1.3.0` is **withheld**: the engineering remediation and Native Windows portability are
complete, but AI-01's genuine product-model acceptance run was not performed because no
suitable GPU host is available; no thresholds were changed. The 40/40 figure in the AI-01
record is label agreement in a blind review performed by an AI subagent (not an independent
human reviewer).
Licence: [Apache-2.0](LICENSE) and [NOTICE](NOTICE). Local credentials are never committed;
report vulnerabilities according to [`SECURITY.md`](SECURITY.md).
