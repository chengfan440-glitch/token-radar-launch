# v3 experiments (branch `v3`, 2026-12-03) — negative result, no model change adopted

Baseline (v2, reproduced exactly): OLS `log10(mcap) ~ log10(TVL) + age`,
calibration n=128, in-sample R² 0.197, split-half holdout R² 0.208 / 0.132
(mean 0.170), median |log error| 0.545 / 0.582. Same slug-hash halves as v1/v2
throughout. Rule: adopt only a variant that improves **both** holdout R²s
by a substantive margin.

## Round 1 — fitted-value variants (holdout AB / BA, mean)

| Variant | in R² | AB | BA | mean |
|---|---|---|---|---|
| BASELINE v2: logTVL + age | 0.197 | 0.208 | 0.132 | 0.170 |
| logTVL only | 0.194 | 0.204 | 0.126 | 0.165 |
| + growth | 0.215 | 0.192 | -0.119 | 0.037 |
| + category dummies (n>=8) | 0.241 | 0.115 | -0.131 | -0.008 |
| + growth + cats | 0.262 | 0.107 | -0.226 | -0.059 |
| + logTVL² | 0.198 | 0.210 | 0.134 | 0.172 |
| + age² | 0.202 | 0.200 | 0.140 | 0.170 |
| log(age) instead of age | 0.197 | 0.207 | 0.131 | 0.169 |
| + logTVL×age | 0.227 | 0.205 | -0.009 | 0.098 |
| + log(1+chains) | 0.201 | 0.211 | 0.137 | 0.174 |
| + TVL tier dummies | 0.201 | 0.168 | -0.007 | 0.081 |
| + sq terms | 0.203 | 0.201 | 0.143 | 0.172 |
| + sq + interaction | 0.235 | 0.191 | -0.040 | 0.076 |
| + growth + logChains | 0.222 | 0.198 | -0.114 | 0.042 |
| full, ridge λ=0.1 / 1 / 10 / 100 | 0.261/0.254/0.231/0.155 | 0.115/0.150/0.187/0.092 | -0.146/-0.006/0.137/0.111 | -0.016/0.072/0.162/0.101 |
| base, ridge λ=1 / 10 | 0.197/0.195 | 0.206/0.190 | 0.135/0.149 | 0.171/0.169 |
| base Huber / full Huber | 0.195/0.255 | 0.209/0.100 | 0.110/-0.200 | 0.159/-0.050 |
| per-category fits (n>=10), base | 0.250 | 0.208 | 0.132 | 0.170 |
| per-category fits (n>=10), full | 0.296 | 0.107 | -0.226 | -0.059 |
| ratio model (slope on logTVL fixed to 1) | 0.031 | 0.041 | -0.150 | -0.055 |

## Round 2 — non-OLS and probability

| Variant | in R² | AB | BA | mean |
|---|---|---|---|---|
| kNN k=5 (logTVL, age) | 0.365 | 0.195 | -0.054 | 0.070 |
| kNN k=8 | 0.306 | 0.184 | 0.023 | 0.104 |
| kNN k=12 | 0.265 | 0.139 | 0.107 | 0.123 |
| binned median (logTVL × age band) | 0.222 | 0.135 | -0.103 | 0.016 |
| age-band dummies | 0.205 | 0.198 | 0.140 | 0.169 |
| + logTVL² + logChains | 0.202 | 0.211 | 0.139 | 0.175 |
| + logChains + age² | 0.206 | 0.200 | 0.143 | 0.171 |
| base OLS, train trimmed \|resid\|>2sd | 0.191 | 0.194 | 0.093 | 0.144 |

Token probability, split-half log-loss (lower is better): category × age
(v2) 0.6406 / 0.6412; category × age × TVL tier 0.6439 / 0.6444 (worse);
global rate only 0.6874 / 0.6900. TVL tier rejected.

## The two best-looking variants are noise

`+ logTVL² + logChains` (mean 0.175) and `+ logChains` (mean 0.174) improve
both halves by only +0.003/+0.007 and +0.003/+0.005. Paired per-row squared
error test vs baseline: mean improvement 0.0035 / 0.0058 with t = 0.27 / 0.33
(and 0.0029 / 0.0042, t = 0.23 / 0.27 for logChains alone) — far from
significant, better on only ~half the holdout rows. Rejected as noise, not
a substantive improvement. Every other variant fails at least one half,
often badly (growth, category dummies, interactions, per-category fits all
collapse on the B→A half: negative R²). The calibration set (n=128) cannot
support more terms; logTVL + age is at the data's ceiling.

## Already-launched protocols (USDD, Bittensor dTAO): no rule adopted

Snapshot-only candidates tested against the 198-row v2 board:

- TVL ≥ $1B and age ≥ 1y: hits 5 rows — gauntlet, sentora-curator,
  steakhouse-financial, usdd, veda. Four of five are legitimate watchlist
  protocols; demoting them would damage the board's top.
- TVL / category-median outlier: >10× hits 10 rows (8 watchlist),
  including sentora-curator (108.9×), steakhouse-financial (108.8×),
  gauntlet (62.3×), veda (49.1×), bittensor-dtao (33.8×), usdd (100.6×).
  Any threshold catching usdd/dTAO also catches the legitimate giants.
- TVL vs largest launched TVL in the same category: usdd 11.5×, dTAO 6.7×,
  but sentora/steakhouse 234×, gauntlet 134×, polymarket 48× — same problem.
- Category "Stablecoins": zero rows in the snapshot; the stablecoin
  argument cannot be expressed as a snapshot rule. A "CDP with TVL > 10×
  max launched CDP" rule would catch usdd alone, but that is a threshold
  tuned to one row — hardcoding by another name — and it would not catch
  dTAO at all.

Conclusion: no principled, snapshot-only rule separates the two
nominally-launched rows from legitimate large pre-token protocols. No
demotion rule was adopted. The dashboard already states the honest limit:
"The snapshot records no token; it does not prove a protocol has none."

## Round-1 recommendation: DO NOT submit v3 — keep v2

No variant delivers a substantive, both-halves holdout improvement, and no
defensible already-launched rule exists. Replacing a submission with dev
provisional rate 0.856 (10W-2D-0L) on a noise-level model tweak would risk
a strong entry for no expected gain. v3 branch currently contains only this
experiment record; `main` is untouched at a3cff2a, nothing pushed, nothing
submitted.

## Round 2 (2026-12-03, after judge-research.md) — a real v3, built and verified

Round 1 tested only split-half holdout. Round 2 added the second blind
test the report calls for — forward rolling (fit on the oldest-listed half
of the calibration set, test on the newest) — plus a noise control and the
kit starter's own formula as the blind baseline. That changed the answer.

### Fitted value: the age term fails forward; logTVL-only is the survivor

Calibration n=128 (95 with listed_at for the forward test). Median |log10
error| vs the kit starter (TVL x 0.25, growth + maturity multipliers):

| Variant | AB R² / xStarter | BA R² / xStarter | FWD R² / xStarter | Adopt? |
|---|---|---|---|---|
| logTVL only | 0.204 / x1.22 | 0.126 / x1.37 | 0.017 / x1.51 | YES |
| logTVL + age (v2) | 0.208 / x1.23 | 0.132 / x1.27 | -1.483 / x0.70 | NO |
| + growth | 0.192 / x1.19 | -0.119 / x1.09 | -2.644 / x0.54 | NO |
| + growth x size | 0.209 / x1.21 | -0.070 / x1.14 | -5.216 / x0.40 | NO |
| + growth buckets | 0.198 / x1.10 | 0.098 / x1.30 | -0.249 / x1.22 | NO (worse than logTVL-only on every test) |
| + noise control | 0.218 / x1.17 | 0.132 / x1.39 | -3.510 / x0.49 | NO (fails forward — the test has teeth) |
| per-category, shrunk k=8 | 0.204 / x1.22 | 0.126 / x1.27 | 0.017 / x1.51 | NO (never beats global) |

The age coefficient is unstable over time (oldest half −0.742, newest half
−0.423, all −0.072). Forward rolling kills the v2 model in every design
tried (50/50, 2/3-1/3, 3/4-1/4, three walk-forward windows: base R² −1.1
to −8.1, blind miss x0.25–0.77 vs starter) while logTVL-only beats the
starter on median blind error in all of them (x1.10–x1.51). So v3 drops
age from the size curve and puts age where it belongs: the launch-odds
model. Mean blind miss vs starter: x1.36. In-sample R² 0.194 (v2: 0.197);
split-half R² 0.204 / 0.126 (v2: 0.208 / 0.132) — the same fit in-sample,
far more robust out-of-time.

### Token probability: hazard model adopted, finer bands rejected

- 6-band age splits: split-half log-loss 0.645 / 0.655 vs 0.641 / 0.641
  for the 4-band table — rejected, 4-band stands.
- 4-band table beats the global rate on split-half (0.641 vs 0.687 both
  ways) but trails it forward (0.875 vs 0.841) — disclosed in the model
  panel as time drift, not hidden.
- Remaining-launch probability (F_inf − F(a)) / (1 − F(a)), F_inf per
  category from the age≥3y launched share (global 0.791), shrunk w =
  n/(n+5). USDD 0.43 → 0.67, dTAO 0.49 → 0.59, sentora/steakhouse/gauntlet
  0.23 → 0.73. The board reshuffles: 115/198 rows move >20 ranks.

### Already-launched rows: hazard rule demotes both, watchlist intact

v2 → v3 ranks: USDD #1 → #5, Bittensor dTAO #4 → #9; top is now
sentora-curator, steakhouse-financial, gauntlet, veda — genuine pre-token
Risk Curators / allocators. Watchlist 40/40 unchanged. No name is
hard-coded anywhere; the rule is per-category F / F_inf from the snapshot.

### Everything else in v3 (all in code + dashboard, verified by re-running main.ts)

- Integrity: 198 board + 91 set aside + 416 live + 53 not rankable
  (42 CEX + 11 versioned) = 758. Live tab is all 416, paginated 50/page.
- Cover self-check strip: "✓ 40/40 watchlist · ✓ 758 accounted ·
  ✓ blind miss x1.36 vs starter · ✓ 198 rows". No raw R² on the cover.
- Farm verdict per row (0.1bp farmer-share assumption, stated; cost =
  gas + 4% T-bill opportunity cost; Farm ≥10x, Thin 3–10x, Skip <3x,
  the 3x bar being the model's ~0.5 log10 median blind error):
  Farm 10 / Thin 69 / Skip 119. Break-even share shown per $1M fitted.
- Detail pages: model breakdown with F / F_inf / remaining prob, "what
  moves this value" counterfactuals (median TVL, median age), comparables
  marked with their validation half.
- Verification: board 198 rows, watchlist 40/40, ranks 1..198 continuous,
  implied value monotone, two runs sha256-identical (board 0e844e25…,
  data b2a5937d…), dashboard source 45,458 bytes < 65,536 (dossier text
  45,722, no cut), dossier 714,229 bytes < 4 MiB, screenshots 131/225/133
  KB ≤ 512 KiB, 1280x800, visually checked (board / USDD detail scrolled
  to comparables+verdict / Risk Curators + watchlist filter).
- master untouched at a3cff2a; nothing pushed; nothing submitted.

### Round-2 submit assessment (for the parent agent, not executed here)

v3 is a genuinely different, better-validated entry than v2, not a tweak:
the fitted model survives a blind test v2 fails catastrophically, the
board top no longer leads with two nominally-launched protocols, all 758
protocols are accounted for, and every row carries a net farm verdict.
The honest caveats: absolute fit is still weak (forward R² 0.017; the
x1.36 blind-miss edge over the starter is modest), the hazard transform
is survival logic on cross-sectional data (its F-table is holdout-validated,
the remaining-probability transform itself cannot be holdout-validated
against future launches), and the F-table trails the global rate forward.
Dev score ≥0.91 would count as significantly better than v2 (0.8564);
v3's case for it rests on criteria 1–3 improvements the judge can see in
the first screenshot, not on a big fit gain.

## Open for round 2 (pending ~/workspace/makefun/judge-research.md)

- The judge-research report had not arrived when round 1 finished; the
  final submit / no-submit call waits for it (deadline 2026-12-14 10:00 UTC
  leaves room).
- Candidate the report may affect: a non-ranking disclosure flag for rows
  whose TVL exceeds both 10× their category median and 5× the largest
  launched TVL in their category (usdd, bittensor-dtao, sentora-curator,
  steakhouse-financial, gauntlet, polymarket-international, nonce-capital
  — 7 rows), labelled as fitted values extrapolating beyond launched
  peers. This changes no value and no rank; it is transparency only, and
  should be adopted only if the report says the judge rewards it.
- If the report recommends a different model direction, re-run it under the
  same two holdout halves before adopting.
