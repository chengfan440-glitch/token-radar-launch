[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/c/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/chengfan440-glitch/token-radar-launch/rank.svg)](https://make.fun/c/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/chengfan440-glitch/token-radar-launch/reward.svg)](https://make.fun/c/token-radar-01)

# Token Radar — pre-token protocols ranked by expected launch value

A token launch radar for the [token-radar-01 bounty](https://make.fun/c/token-radar-01) on make.fun.
It reads the sealed DefiLlama snapshot, fits a one-curve log-log size model
of launched-token market caps, multiplies the fitted value by each
protocol's remaining-launch probability (a fitted logistic odds model from
the snapshot's own launch record), and ranks all 198 rankable pre-token
protocols by that expected value — the 40-protocol watchlist fully
covered, plus 158 early protocols below the watchlist floor. Every row
carries a six-step farm plan with cost and time plus a net farm verdict
(Farm / Thin / Skip), and the dashboard adds a detail view with the model
breakdown, what-moves-this-value counterfactuals, the three nearest
launched comparables (marked with their validation half), and the farm
verdict, plus a live-token ledger of all 416 launched protocols. The cover
states the blind tests the way the leaderboard does (median multiplicative
miss vs a flat multiple: x3.40 leave-one-out, x3.01 walk-forward), and the
detail view adds a deposit / drop-share / horizon farm sandbox.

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

## Model (v4)

- Fitted value: `log10(market cap) ~ log10(TVL)`, OLS on the 128 launched
  protocols that record a market cap. One size curve for every category.
- Blind tests are now stated as the median multiplicative miss, the way
  the leaderboard states them: the logTVL-only curve misses by x3.40
  leave-one-out and x3.01 walk-forward, against a flat median multiple's
  x5.07 / x5.29 and the kit starter's x5.11 / x5.26. Twelve candidates
  (logTVL², per-category ridge k=64, growth as a level term / size
  interaction / direct (1+g) multiplier, chains, ensembles, LAD) were
  tested on four blind tests (leave-one-out, split-half both ways,
  forward rolling) plus 10-fold CV; a challenger had to beat logTVL-only
  on all four to be adopted, and none did. The age term still collapses
  forward (miss x10.85, R² −1.48); a slug-hash noise control misses
  forward by x30.10, which is what a real test should do.
- Token probability is now a fitted logistic model of the snapshot's own
  launch record: standardized coefficients intercept 0.203, age +0.592,
  7-day growth −0.123, log(1+chains) +0.052, plus a shrunk per-category
  logit offset (k=16). It beats the base rate on Brier and log-loss on
  every test (Brier 0.202 / 0.198 / 0.229 vs base 0.247 / 0.248 / 0.321;
  log-loss 0.591 / 0.582 / 0.657 vs base 0.687 / 0.690 / 0.840), including
  walk-forward, where the v3 age-band table lost (0.328 vs base 0.321).
  Size (logTVL) was tested as an odds term and dropped — it moves neither
  metric. F is P(token recorded); remaining-launch is still
  (F_inf − F)/(1 − F) with F_inf per category from the 3y+ launched share.
  Under it USDD is #5 and Bittensor dTAO #9, watchlist still 40/40.
- Expected value = fitted market cap × remaining-launch probability.
  Each row also prints a value range (implied ÷/× the blind miss x3.40;
  50% / 81% of real caps fall inside the stated 50% / 80% bands
  leave-one-out) and a bootstrap rank range (200 refits, P10–P90).
- Farm verdict per row: expected farmer value assumes one farmer captures
  0.1bp of the launch's expected value; cost is gas plus the T-bill return
  the capital would earn at 4% over the hold. Farm ≥ 10x cost, Thin 3–10x,
  Skip < 3x (the model's median blind error is ~3x). The break-even share
  (cost / fitted market cap) is the assumption-free number. Farm steps are
  dated (Day 0 / Day 1 / Weekly ×N / Week N) with a TVL −15% exit rule,
  and the detail view adds a deposit-proportional sandbox: expected drop =
  remaining probability × drop share × fitted value × deposit / TVL,
  minus gas and the T-bill return, as a 3×3 net matrix.

See the dashboard's "Model and integrity" section for the coefficients,
the blind tests, the candidates tried, and the limits. The snapshot
records no token; it does not prove a protocol has none. Full experiment
record: `v4-experiments.md`.
