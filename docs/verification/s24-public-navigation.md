# S24 verification: direct public views and first-click destinations (PUB-02)

Every first-click destination in the README and Wiki is now an independently addressable
replay state. The state lives in the query string (`?view=…&fixture=…&order=…`), while the
recorded replay keeps its legacy `#replay/<mode>/<index>` hash. Reload restores the same
view and fixture; view changes push one History entry so Back returns to the previous view.

## Link-to-destination table

| First click | URL state | Destination | Reload / Back |
| --- | --- | --- | --- |
| Watch film / poster | `?view=film` | Release film player, captions off by default | Reload keeps the player; Back returns to the previous view |
| Try G01 portfolio | `?view=portfolio&fixture=G01#replay/g01/0` | Recorded replay at the seeded G01 portfolio | Reload keeps the seed; Back returns to the previous view |
| Run P01 cutoff experiment | `?view=policy&fixture=P01` | AI Policy Lab with the P01 fixture selected | Reload keeps Policy Lab; Back returns to the previous view |
| Verify a receipt | `?view=receipt&order=G01-SPOT-01` | Example receipt with business outcome and verification status | Reload keeps the receipt; another order is independently addressable |
| Local API lab, Eligibility, Economics | `?view=live`, `?view=eligibility`, `?view=economics` | Existing replay views | Reload keeps the view |
| Example receipt switch | `?view=receipt&order=G01-FUND-01` | Allocated fund receipt, verified against the committed evidence | Reload keeps the order |

The receipt view compares the receipt computed by the deterministic replay with the
committed `evidence/g01/golden-run.json` pack field by field, shows the pack business digest
and the per-field match, and offers a secondary JSON download. Release-specific downloads
remain secondary actions.

## Browser evidence

`pnpm s24:capture` builds the web replay, serves the static build locally and records
`evidence/s24/public-navigation.json`. The evidence contains nine checks and seven
screenshots:

- film view opens the player, not a raw MP4;
- seeded G01 portfolio survives reload;
- Policy Lab opens with P01 selected;
- G01 spot receipt shows `Spot order filled`, `VERIFIED` and the pack digest;
- G01 fund receipt is independently addressable and verified;
- clicking a view pushes History and Back returns to the portfolio;
- all four destinations open at a 390 px phone viewport without horizontal overflow;
- no page/console errors in the direct views;
- the reviewed README first screen and the tested Wiki film page are captured from the
  public repository.

Screenshots (SHA-256 recorded in the evidence):

| File | Content |
| --- | --- |
| `docs/media/s24-film-view-desktop.png` | Film player opened from `?view=film` |
| `docs/media/s24-portfolio-g01.png` | Seeded G01 portfolio from the direct link |
| `docs/media/s24-policy-p01.png` | Policy Lab with `Fixture P01 selected` |
| `docs/media/s24-receipt-spot.png` | Spot receipt with business outcome and verification status |
| `docs/media/s24-receipt-phone.png` | Example receipt at 390 px |
| `docs/media/s24-readme-first-screen.png` | Reviewed README first screen (public GitHub page) |
| `docs/media/s24-wiki-release-film.png` | Tested Wiki Release Film revision |

Tested Wiki revision: `5e758cd`. Offline verification: `pnpm s24:verify` (also in CI and the
release-check matrix). The URL parser is unit-tested in
`apps/web/test/navigation.test.ts` and the legacy replay state remains in
`apps/web/test/replay-state.test.ts`.

## Acceptance

- A signed-out desktop and phone-width session opens each action in one click; reload keeps
  the selected view, displayed fixture and effective media asset; Back returns to the
  previous view.
- The walkthrough works without a wallet, model key or local RPC.
- The link-to-destination table, README first-screen screenshot and tested Wiki revision are
  published above.
- Static local serving is used for the route evidence; the published Pages deployment stays
  covered by the A08 public checks.

## Recorded limitations

- The local browser evidence serves the built replay from `127.0.0.1`; the public Pages
  deployment is verified separately by A08.
- External screenshots depend on the public GitHub pages; the local route checks do not.
