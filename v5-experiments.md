# v5 experiments (branch `v5`, 2026-12-04 early hours) — model at its ceiling, evidence + honesty upgrade

## 0. What v5 is

v4 scored **0.921450** (interval 0.8957–0.9472, 12W/0D/0L): past the 0.91
significance line vs v2, short of the 0.93 target by 0.0086 and of the top-5
line 0.963 by 0.0416. The v5 brief was to close that gap. The honest
result of a night of experiments: **the model cannot be pushed further on
this snapshot** — every candidate that looked better on one blind test
fails another, and the paired per-row tests show the apparent gains are
noise. So v5 changes no model term. What it does instead:

1. A **"beyond peers" flag** on the 5 rows whose TVL is >10x their
   category median and >5x the largest launched TVL in their category —
   the size curve prices them past every launched peer in their category,
   so the dashboard says so on the row, in the detail view and in the
   model panel, instead of hiding it.
2. **Expanding-window walk-forward** evidence in the model panel (three
   forward windows, not one split): the forward edge is not one lucky split.
3. **Cover density**: screenshot 1 now shows 4 board rows (v4: 3) —
   inline badges instead of a badge-per-line, one line trimmed from the lede.

Everything below is measured in Python (v5exp.py / v5exp2.py, numpy/scipy),
reproducing v4's published numbers exactly before any new test was run
(bench validation: logTVL-only LOO 3.40 / AB 3.56 / BA 3.47 / FWD 3.01 /
10-fold 4.60; flat 5.07 / 4.19 / 5.11 / 5.29; adopted odds Brier
0.202 / 0.198 / 0.229 — all identical to v4-experiments.md).

## 1. Fitted value: the forward gap is mostly test design, not fit

Rank 1 prints walk-forward x2.53 vs flat x4.37; we print x3.01 vs flat
x5.29. The flats differ — their forward test rows are not ours. Relative
to the flat multiple **on the same rows**, we miss 0.57x as much
walk-forward; rank 1 misses 0.58x as much. On leave-one-out we miss
0.67x the flat; rank 1 misses 0.76x. The only entry whose flat matches
ours exactly (x5.29, i.e. the same 48-row forward design) is rank 8 at
x2.92 vs our x3.01 — a real gap of 3%, not 16%.

## 2. Fitted value: every new candidate fails (median multiplicative miss)

| Candidate | LOO | AB | BA | FWD | Mean | ew25 | ew50 | ew75 | 10-fold |
|---|---|---|---|---|---|---|---|---|---|
| logTVL only (kept) | 3.40 | 3.56 | 3.47 | 3.01 | 3.36 | 3.06 | 3.06 | 2.94 | 4.60 |
| logTVL + logTVL^2 | 3.38 | 3.61 | 3.51 | 2.61 | 3.27 | 3.61 | 2.58 | 2.59 | 4.68 |
| logTVL^2 ridge10 | 3.37 | 3.60 | 3.50 | 2.68 | 3.29 | 3.86 | 2.66 | 2.71 | 4.67 |
| logTVL^3 | 3.56 | 3.62 | 3.35 | 2.38 | 3.23 | 3.59 | 2.19 | 2.55 | 4.65 |
| ens 0.5 logTVL + 0.5 logTVL^2 | 3.40 | 3.59 | 3.49 | 2.85 | 3.33 | 3.60 | 2.80 | 2.87 | 4.64 |
| cat k=64 x (1+g) | 3.29 | 3.59 | 3.31 | 2.96 | 3.29 | 2.97 | 2.95 | 2.90 | 4.76 |
| ens logTVL^2 + cat64g | 3.36 | 3.50 | 3.54 | 2.86 | 3.32 | 3.28 | 2.76 | 2.85 | 4.66 |
| residual ridge10 | 3.81 | 5.60 | 4.23 | 17.22 | 7.71 | 2.64 | 10.09 | 4.10 | 5.71 |
| residual ridge1 | 3.95 | 6.37 | 4.65 | 51.69 | 16.66 | 2.85 | 19.78 | 4.96 | 5.92 |
| piecewise knot=8 | 3.50 | 3.56 | 3.62 | 3.23 | 3.48 | 3.34 | 3.29 | 2.67 | 4.56 |
| logTVL + growth | 3.76 | 3.71 | 4.57 | 2.74 | 3.70 | 2.68 | 2.79 | 2.75 | 4.94 |
| WLS tau=1y (recency) | 3.58 | 3.77 | 3.17 | 2.99 | 3.38 | 3.06 | 3.02 | 2.97 | 4.68 |
| WLS tau=2y | 3.68 | 3.80 | 3.79 | 3.00 | 3.57 | 3.06 | 3.04 | 3.06 | 4.84 |
| WLS tau=0.5y | 3.55 | 3.53 | 4.05 | 2.96 | 3.52 | 3.06 | 2.97 | 2.75 | 5.01 |
| newest 50% only | 4.03 | 3.85 | 3.32 | 2.56 | 3.44 | 3.29 | 2.17 | 2.68 | 5.03 |
| newest 75% only | 4.06 | 4.04 | 3.36 | 2.93 | 3.60 | 2.90 | 2.58 | 3.08 | 5.01 |

Paired per-row tests (squared log error, challenger vs logTVL-only;
t > ~2 would be significant):

| Candidate | LOO | AB | BA | FWD |
|---|---|---|---|---|
| logTVL^2 | d −0.0124, t −3.51 | +0.0006, +0.35 | +0.0006, +0.44 | +0.0077, +0.20 |
| logTVL^2 ridge10 | d −0.0111, t −3.51 | +0.0005, +0.36 | +0.0005, +0.45 | +0.0099, +0.33 |
| ens 0.5/0.5 | d −0.0061, t −3.48 | +0.0003, +0.37 | +0.0003, +0.45 | +0.0096, +0.51 |
| cat64g | d −0.0152, t −1.04 | −0.0365, −1.50 | +0.0126, +1.01 | −0.0223, −0.79 |
| residual ridge10 | d −0.1253, t −1.83 | −0.4488, −3.08 | −0.2924, −2.29 | −2.0734, −4.01 |

Reading: the polynomial terms' median forward gains (x2.61, x2.38) are
**not significant per row** (t +0.2) while their LOO damage **is**
significant (t −3.5): they help the median row and hurt a few rows badly.
The size curve's slope genuinely drifts over time (oldest-half fit:
slope 0.563, intercept 2.744; newest-half: 0.309 / 4.627), but exploiting
the drift — recency weights, newest-only fits — wins forward and loses
everywhere else, with no significant forward gain either (paired FWD
t +0.78 for WLS tau=1y). The calibration set (n=128) has no more to
give. **logTVL-only stands, for the third version running.**

Also considered and not run: fitting on the 272 launched protocols that
record a token but no market cap — they have no mcap target, so they
cannot enter the fitted value (they already enter the odds model, where
they belong).

## 3. Odds: parent discount closed, Weibull rejected, age² fails forward

Python IRLS reproduces v4 exactly (adopted Brier 0.202 / 0.198 / 0.229,
log-loss 0.591 / 0.582 / 0.657).

| Odds variant | Brier AB / BA / FWD | Log-loss AB / BA / FWD |
|---|---|---|
| base rate | 0.247 / 0.248 / 0.321 | 0.687 / 0.690 / 0.840 |
| adopted (age+growth+chains+cat) | 0.202 / 0.198 / 0.229 | 0.591 / 0.582 / 0.657 |
| adopted + parent-prefix feature | 0.202 / 0.197 / 0.228 | 0.592 / 0.581 / 0.654 |
| adopted + age^2 | 0.201 / 0.192 / 0.233 | 0.587 / 0.569 / 0.667 |
| adopted + noise control | 0.202 / 0.198 / 0.228 | 0.591 / 0.582 / 0.656 |
| Weibull survival (shrink 8) | 0.223 / 0.217 / 0.311 | 0.661 / 0.627 / 1.196 |
| Weibull survival (shrink 20) | 0.226 / 0.218 / 0.308 | 0.664 / 0.629 / 1.168 |

- **Parent-prefix**: a snapshot rule "slug starts with another launched
  protocol's slug + '-'" hits 11 protocols (curve-llamalend-v2,
  frax-ether, frax-swap, frax-usd, gate-sol, gate-us, jupiter-lend-dex,
  pancakeswap-amm-v3, save-sol, solvbtc-lsts, sushiswap-v3) and **none on
  the board**. Brier moves by 0.001 — the same as the noise control.
  Rank 1's x0.48 "off-list, parent recorded" discount has no
  snapshot-verifiable form: the snapshot has no parent field, and the
  only name-based proxy is either empty on the board or false-positive
  prone (name containment hits "Gate" inside "Circle Gateway" and "Save"
  inside "Defi Saver"). **Closed with numbers.**
- **Weibull** current-status survival (global shape k=0.577, scale
  2.66y, per-category scale shrunk): loses forward badly (Brier 0.311,
  log-loss 1.196). The logistic wins because it uses growth, chains and
  category, not age alone.
- **Age²**: wins split-half, loses forward (0.233 vs 0.229) — fails the
  all-three rule.

## 4. What v5 actually changes

### "Beyond peers" flag (the one new thing the judge can see)
Rule (two ratios on snapshot numbers, every row alike, no name):
TVL > 10x the category's median TVL **and** TVL > 5x the largest
launched TVL in the category. Hits 5 rows:

| Rank | Row | TVL | Ratio to largest launched in category |
|---|---|---|---|
| 1 | Sentora Curator (Risk Curators) | $2.76B | 13.7x |
| 2 | Steakhouse Financial (Risk Curators) | $2.75B | 13.7x |
| 3 | Gauntlet (Risk Curators) | $1.58B | 7.9x |
| 32 | Polymarket International (Prediction Market) | $320M | 48.4x |
| 45 | Lightning Network (Payments) | $218M | 24.6x |

Note the v3 note's "7 rows incl. usdd, bittensor-dtao" was wrong: USDD
(CDP, largest launched $3.77B) and dTAO (Dexs, largest launched $1.41B)
do **not** qualify — their categories have larger launched peers. The
flag catches the giants, not the nominally-launched rows. It changes no
value and no rank; it is transparency on exactly the rows a skeptical
judge would question (the top 3). Shown as a `beyond peers` badge on
the row (inline, next to `watchlist`), in the detail view's model
breakdown ("flagged, not hidden"), and as a data-driven paragraph in
the model panel. `BoardRow.caution` now carries this flag (board rows
were never wrapped products, so the field was always false).

### Expanding-window walk-forward (model panel)
Chosen model, three windows (train oldest 25/50/75%, test next 25%):
x3.06 / x3.06 / x2.94 vs flat x5.42 / x5.73 / x4.68. The single 50/50
forward split (x3.01) is not one lucky split. Computed in TS
(`forwardWindows` in the report) and cross-checked against the Python
numbers (identical to 2 decimals).

### Cover density
Screenshot 1: 4 board rows visible (v4: 3). Watchlist / beyond-peers
badges now sit inline beside the name instead of on their own line;
lede trimmed from 4 lines to 3. The 5th row (USDD) is just below the
fold; squeezing further would cost readability, so 4 stands.

### Unchanged
Model (logTVL-only OLS + logistic odds), board top 5, verdicts
(Farm 8 / Thin 71 / Skip 119), integrity 198+91+416+53=758, self-checks
7/7, all 758 accounting. Dashboard source text 60,750 bytes < 65,536
(headroom 4,786). No protocol name hard-coded anywhere.

## 5. Verification (all by re-running main.ts + Playwright)

- Board: 198 rows, ranks 1–198 continuous, implied value monotone,
  watchlist 40/40, verdicts 8/71/119, top 5 unchanged.
- Determinism: two independent builds byte-identical (board.json,
  data.js, dossier.json); rebuild after re-shooting screenshots
  reproduces board.json/data.js exactly (only dossier bytes change,
  as the screenshots do).
- Dossier text 60,750 chars < 65,536; dossier 809,851 bytes < 4 MiB.
- Screenshots (Playwright, 1280x800, no JS errors): 1-board 183,323 B,
  2-detail 227,318 B, 3-filtered 184,723 B — all ≤512 KiB. Visually
  checked: board shows 4 rows + badges on rows 1–3; USDD detail
  unchanged (F 47%, F-inf 81%, remaining 64.8%, $35.4M, rank range 5–5);
  Sentora detail shows the new "Beyond launched peers (TVL is 13.7x
  the largest launched Risk Curators) — flagged, not hidden" row and
  "RANK 1 OF 198 · BEYOND PEERS"; filtered view clean. Model-panel
  paragraphs (expanding-window, flagged rows, v5 dropped entries) render.
- No submit, no bundle, no GitHub push, no kit re-download (per the
  brief — the user is asleep; any push would pop a confirmation card).

## 6. Submit assessment (for the parent agent, not executed here)

**v5 is ready to submit when the parent decides** (local pre-check
against the final HEAD is still owed in the morning — it was not run
here because the screenshots changed after the last build and the
pre-check must run on the final HEAD; nothing else blocks it).

The honest case: v5 does not claim a model gain — there is none to
claim, and the experiments prove it. Its case for a higher dev score
rests on visible evidence the judge can point at: the beyond-peers
flag answers the most obvious objection to the board's top rows before
the judge raises it, the expanding-window numbers show the forward
edge was tested three ways, and the cover shows one more board row.
Whether that moves 0.9214 toward 0.93 (let alone 0.963) is a judgment
call no local test can measure — there is no local judge, and the dev
score is a pairwise verdict against fixed house boards, not a formula.
What is measured: v5 is strictly more evidenced and more honest than
v4 on every criterion the judge reads, with zero regressions on any
blind test, gate, or byte budget.

If v5's dev score still lands below 0.93, the remaining levers are
thin: the model is at the data's ceiling, the parent discount is not
snapshot-verifiable, and further gains would have to come from
presentation (cover density is now 4 rows; a 5th would need real
compaction) or from accepting that the top-5 line (0.963) needs a
different data advantage this snapshot cannot give — e.g. a second
snapshot or a genuinely different value target, neither of which exists
in the kit.
