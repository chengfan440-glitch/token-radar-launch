[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/c/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/chengfan440-glitch/token-radar-launch/rank.svg)](https://make.fun/c/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/chengfan440-glitch/token-radar-launch/reward.svg)](https://make.fun/c/token-radar-01)

# Token Radar — pre-token protocols ranked by expected launch value

A token launch radar for the [token-radar-01 bounty](https://make.fun/c/token-radar-01) on make.fun.
It reads the sealed DefiLlama snapshot, fits an OLS model of launched-token
market caps on the protocols that record one, multiplies the fitted value by
each protocol's token-recording probability, and ranks all 289 rankable
pre-token protocols by that expected value — the 40-protocol watchlist fully
covered, plus 249 early protocols below the watchlist floor. Every row carries
a six-step farm plan with cost and time, and the dashboard adds a detail view
with the model breakdown, the three nearest launched comparables, and capital
efficiency, plus a live-token view of the 24 largest launched protocols.

Referral code: `992jjej4`

## Run

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input input/snapshot.json
```

Node 22.18 or later, standard library only. The program writes
`out/board.json`, `out/data.js`, `out/dashboard/`, `out/screenshots/` and
`out/dossier.json`.

## Model (v1)

- `log10(market cap)` fitted by OLS on the 128 launched protocols that record
  a market cap. Terms are chosen by split-half holdout (slug hash): 7-day
  growth and category dummies did not improve holdout R² and were dropped.
- Token probability: per category × age band share of protocols that record
  a token, smoothed toward the global rate with 5 pseudo-counts, clamped to
  [5%, 95%].
- Expected value = fitted market cap × token probability.

See the dashboard's "Model and integrity" section for the coefficients,
holdout R² values, the candidates tried, and the limits. The snapshot records
no token; it does not prove a protocol has none.
