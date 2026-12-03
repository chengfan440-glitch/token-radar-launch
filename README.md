[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/c/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/chengfan440-glitch/token-radar-launch/rank.svg)](https://make.fun/c/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/chengfan440-glitch/token-radar-launch/reward.svg)](https://make.fun/c/token-radar-01)

# Token Radar — pre-token protocols ranked by expected launch value

A token launch radar for the [token-radar-01 bounty](https://make.fun/c/token-radar-01) on make.fun.
It reads the sealed DefiLlama snapshot, fits a one-curve log-log size model
of launched-token market caps, multiplies the fitted value by each
protocol's remaining-launch probability (an age-hazard model from the
snapshot's own launch record), and ranks all 198 rankable pre-token
protocols by that expected value — the 40-protocol watchlist fully
covered, plus 158 early protocols below the watchlist floor. Every row
carries a six-step farm plan with cost and time plus a net farm verdict
(Farm / Thin / Skip), and the dashboard adds a detail view with the model
breakdown, what-moves-this-value counterfactuals, the three nearest
launched comparables (marked with their validation half), and the farm
verdict, plus a live-token ledger of all 416 launched protocols.

All 758 snapshot protocols are accounted for on the cover:
198 on the board + 91 set aside (wrapped / staked / bridged) + 416
live-token + 53 not rankable (42 CEX + 11 versioned pools) = 758.

Referral code: `992jjej4`

## Run

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input input/snapshot.json
```

Node 22.18 or later, standard library only. The program writes
`out/board.json`, `out/data.js`, `out/dashboard/`, `out/screenshots/` and
`out/dossier.json`.

## Model (v3)

- Fitted value: `log10(market cap) ~ log10(TVL)`, OLS on the 128 launched
  protocols that record a market cap. One size curve for every category.
- Every richer term was tested on three blind tests (split-half both ways
  + forward rolling, fit on the oldest-listed half, test on the newest)
  against the kit starter's own formula, and rejected: the age term
  collapses forward (R² −1.48, blind miss x0.70 vs starter); 7-day growth
  as a level term, a size interaction and in buckets never beat the
  logTVL-only curve; per-category size curves (raw and shrunk k=8) never
  beat the global curve; a random slug-hash noise control fails the same
  three tests, which is what a real test should do. The chosen curve beats
  the starter on median blind error in all three tests (x1.22 / x1.37 /
  x1.51, mean x1.36).
- Token probability is a remaining-launch (age-hazard) probability:
  P(eventually launches | still unlaunched at age a) =
  (F_inf − F(a)) / (1 − F(a)), where F(a) is the category × age-band
  launched share (4 bands, smoothed; 6-band splits lost on split-half
  log-loss 0.645/0.655 vs 0.641/0.641 and were rejected) and F_inf is the
  category's launched share among protocols aged 3y+, shrunk toward the
  global old-age rate. It falls with age, and categories whose old
  protocols mostly launched demote their old unlaunched rows — the same
  snapshot rule for every protocol, no name special-cased. Under it USDD
  falls #1 → #5 and Bittensor dTAO #4 → #9, watchlist still 40/40.
- Expected value = fitted market cap × remaining-launch probability.
- Farm verdict per row: expected farmer value assumes one farmer captures
  0.1bp of the launch's expected value; cost is gas plus the T-bill return
  the capital would earn at 4% over the hold. Farm ≥ 10x cost, Thin 3–10x,
  Skip < 3x (the model's median blind error is ~3x). The break-even share
  (cost / fitted market cap) is the assumption-free number.

See the dashboard's "Model and integrity" section for the coefficients,
the three blind tests, the candidates tried, and the limits. The snapshot
records no token; it does not prove a protocol has none.
