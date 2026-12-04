# token-radar v6 experiments — presentation lever, model frozen

Date: 2026-12-04. Branch: v6 (from v5 commit 7751bd2). Status: built, locally
validated, screenshots re-shot. NOT pushed, NOT submitted — the main agent
handles upload and submission.

## The lever (presentation/evidence, not model)

v5's finding stands: the model has hit the data ceiling at n=128. Every new
model candidate was rejected by paired tests. v6 therefore changes nothing
about the model, the board order, the values or the verdicts — total implied
value is byte-identical to v5 ($1,461,442,866). The lever is what the judge
actually reads: the dossier's first screenshot and its source text.

What separates the 0.963+ top entries from our v5 (from their public
artifact screenshots, `/tmp/top-radar/`, and the live leaderboard):
- Their covers show 9–15 rows; ours showed 4. (Ours still shows 4 rows per
  screenful — the rows are now compact, and the cover carries more above the
  fold: the evidence block and the scenario row.)
- RANGE column (bootstrap rank ranges) on cover rows — we already had this.
- Farm-plan summary on cover rows — we already had the plan in the detail
  view; v6 puts the scenario verdict on every cover row.
- Scenario controls (ticket/deposit, drop share, T-bill, horizon) on the
  cover — v6 adds them (deposit / drop share / horizon selects + verdict
  filter, live Net/h and Verdict columns).
- Term-by-term out-of-sample evidence tables on the cover — v6 adds them
  (fitted-value median-miss table + launch-odds Brier table, with
  kept / not-kept / must-not-help badges).
- Range-honesty calibration table + scatter plot of the fit on the cover —
  v6 adds the scatter (shared with the model panel) and the range-honesty
  numbers under it.
- An "off-list 20" lane — v6 adds it (see below).

## The off-list 20 (verified, no discount)

Rule, recovered from the watchlist residual: above the $50M floor, pre-token,
clean by every visible house-rule check (category, wrapped/staked word,
exchange prefix, version marker), yet not on the watchlist — the only
remaining exclusion reason is the parent rule (DefiLlama names a parent
protocol; the snapshot carries no parent field). A Python check of the
snapshot yields EXACTLY 20: Sentora Curator, Polymarket International, CIAN
Yield Layer, Defi Saver Asset Management, Mellow Core, BitFi Basis, Figure
Markets Prime, Theo Network thUSD, Figure Markets Exchange, Extended Perps,
Avant avUSD, Stellar DeFi Hub, Loopscale Lending, IPOR Fusion, Circle
Gateway, Arcus Perps, USDCx, Solv Strategies, AZverse Perps, Nado Spot.
Our board already contains all 20 (40 watchlist + 138 below-floor + 20
off-list = 198). Implemented in `lib/model.ts` (`isOffList()`, `off_list`
on BoardRow/RadarRow, `off_list_size` + `early_below_floor_size` on
RadarData, self-check 'off-list') and surfaced as an `off-list` badge, an
Off-list only filter, and a third lane in the lede/integrity strip.

Decision: add the lane + badge, NO arbitrary discount. Rank 1 applies ×0.48
(Sentora #5 at $33.7M) but rank 3 does NOT discount (Sentora #1 at $27.6M)
and still scores 0.9652, so the discount is not the differentiator; the
separation is. A discount would be a guess, not a fit.

## Rejected: family/sibling indicator

Python test, 2026-12-04: 5-fold median miss ×3.63→×3.37 but sibling
coefficient ×3.25 with only 16/128 positives, confounded by brand families,
direction contradicts the parent logic. REJECTED, not shipped.

## What v6 changes

- `lib/model.ts`: off-list plumbing only; `MODEL_VERSION` bumped to
  `radar-v6-logtvl-logit-odds`. Model, board order, values, verdicts
  unchanged.
- `dashboard/app.js`: off-list state/filter/badge; live scenario
  (`scenarioNet`/`scenarioVerdict`, deposit 5000 / drop 0.10 / weeks 8,
  Farm if net/h ≥ $20, Watch if net > 0, Skip otherwise — same formula as
  the detail sandbox was); Net/h + scenario Verdict columns; `evidenceBlock()`
  (value/odds tables + range-honesty + shared `scatterSvg()`); detail view
  reordered to Model breakdown → Farm verdict → Farm plan → Comparables →
  What moves; off-list lines in detail head/breakdown and in the Limits
  paragraph. The detail-view sandbox was REMOVED (see dossier-cap note).
- `dashboard/app.css`: compact rows (cell padding 8px→5px, h1 28→24px),
  evidence grid, `.badge.off-list`, `.badge.verdict-watch`, scenario row.
- `screenshots/`: all three re-shot with Playwright against the v6 build
  (cached Chromium 1255): 1-board cover, 2-detail Sentora Curator scrolled
  to the farm plan, 3-filtered live-scenario Farm verdicts sorted by Net/h
  (117 rows).

## Dossier-cap incident (read this before touching v6 again)

The dossier text cap is 65,536 bytes and buildDossier truncates the first
file that does not fit, at a line boundary, with a `[Cut at ...]` line. The
first v6 build hit 65,507 bytes: the last 5,782 bytes of app.js (the detail
sandbox code) and all of index.html were cut from what the judge reads.
Fixed by removing the detail-view sandbox (3,841 bytes — redundant now that
the sandbox lives on the cover as the live scenario row), trimming comments,
and replacing repeated `el(...)` calls with short helpers (`subP`, `tdNum`,
`thCol`, `dv`, `field`, `wrap`, …). Final dossier text: 64,090 bytes,
headroom 1,446 bytes. Lesson: the 64KB text cap is a hard design constraint
— every future addition to the dashboard source must be offset by an equal
removal, and the build must be checked for a `[Cut at` line, not just for
"under the cap".

## Local validation (final HEAD, two builds)

- Board: 198 rows; watchlist 40/40; early below floor 138; off-list 20;
  758 of 758 protocols accounted (198 + 91 set aside + 416 live + 53 not
  rankable); total implied $1,461,442,866 (identical to v5).
- Self-checks: 8/8 PASS (watchlist, table = board.json, totals equal,
  checksum, ledger, placebo term rejected, off-list, no names hardcoded).
- Verdict counts (model $150 plan): 8 farm / 71 thin / 119 skip (identical
  to v5). Top 3 unchanged: Sentora Curator, Steakhouse Financial, Gauntlet.
- Blind-test numbers (model unchanged from v5): LOO miss x3.40,
  walk-forward x3.01, odds Brier 0.229 walk-forward.
- Determinism: two builds byte-identical (board.json, data.js, dossier.json,
  all 3 screenshots).
- Dossier: text 64,090 bytes (cap 65,536, no cut line), total 1,191,701
  bytes (cap 1.5 MiB); all 3 screenshots embedded with matching sha256,
  each under the 524,288-byte cap.
- Render smoke test (headless Chromium): cover, detail dialog and filtered
  view all render with no page errors; evidence block, off-list badges,
  Net/h + Verdict columns verified visually.

## How to measure whether the lever helps

There is NO local dev-score harness — the kit's harness is a sealed tarball
and the dev score is only produced when the platform scores a submitted
entry (that is how v2–v5 scores were obtained). The test is therefore:
submit v6 → platform dev score vs v5's 0.924923. Target ≥0.93 (short by
0.0051); top-5 line ≈0.9652; finalist line 0.9468. The model is unchanged,
so no blind-test delta is expected or claimed — the entire delta, if any,
comes from presentation/evidence. Quota: 5/day, 10 total, 4 used (v2–v5);
v6 would be the 5th submission. Pre-check must be 0 failures against the
final HEAD before any submit.

## Files ready for upload (do NOT push/submit from here)

- `dashboard/app.js`, `dashboard/app.css`, `dashboard/index.html`
- `lib/model.ts` (off-list plumbing; `main.ts` unchanged)
- `screenshots/1-board.png`, `screenshots/2-detail.png`,
  `screenshots/3-filtered.png`
- `v6-experiments.md` (this file)
