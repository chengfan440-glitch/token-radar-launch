# v8 experiments (branch `v8`, 2026-12-04) — farm evidence on every row

## 0. What v8 is

v7 scored **0.935714** (90% CI 0.9188–0.9527, 20W/0D/0L): target ≥0.93 passed,
finalist line 0.9468 missed by 0.0111 on the point estimate (CI upper 0.9527
above it, margin +0.0059), top-5 line ≈0.9652 missed by 0.0295. v7's
cover-density lever did NOT measurably pay off (−0.0054 vs v6 is noise;
significance threshold ~0.0234; both 20-0). The model is frozen (v5 finding
stands: n=128, every new candidate rejected by paired tests — see §3 for why
the top entries' numbers do not reopen it).

The lever v8 builds is **farm evidence on every row** — the one concrete thing
the 0.9652+ entries show that v7 does not, and it sits on criterion 3 (farm
plan: each row needs a concrete plan with cost and time), the criterion v7
only evidenced in the detail view and in the live-scenario Net/h column:

1. **Cover: a Farm plan column on every board row** — `6 steps · $21.49` /
   `1.5 h · 30 d hold` (steps, plan cost, hands-on time). Freed by dropping the
   `Token prob.` and `Fitted mcap` columns and folding both into the Expected
   value cell's sub-line (`fitted $90.2M · 72%`), so the value derivation is
   still verifiable on every row. The column is sortable by plan cost.
2. **Detail view: a net decomposition strip** in the Farm verdict section —
   Gas / T-bill / Expected value / Net (total) / Hands-on / Net per hour, all
   from shipped fields plus honest arithmetic.
3. **Detail view: a net-by-drop×ticket grid** (`Net at other sizes`) — the
   3×3 net table over $1,000/$5,000/$25,000 × 5%/10%/20% at 8 weeks, from
   `row.sandbox_net`, which model.ts computes and data.js ships but no
   dashboard version has ever displayed (the interactive detail sandbox that
   used it was removed in v6 for cap headroom; this static table is far
   cheaper in bytes).

## 1. What the top entries do that v7 doesn't (measured 2026-12-04)

Fresh leaderboard: 25,568 entries; #1/#2 **0.966767**, #3–5 **0.965208**,
rank 40 **0.959650**. Cover screenshots of the current top entries are in
`v8-top/` (untracked research material: r1/r2/r3/r6/r8/r11 covers,
r2-shot2, r8-shot2, fetched 2026-12-04):

| entry | rows on cover | farm evidence on the cover | detail view |
|---|---|---|---|
| rank 1 | **13** | verdict column `VERDICT · NET OF FEES` with drop/fees breakdown per row | (not fetched) |
| rank 2 | **11** | **FARM PLAN column on every row**: `Curated vault / 9 steps · 2.3 h · 84 d · no ticket pays` | worked value table (running totals), 3×3 net-by-drop×ticket grid, farm-plan net decomposition strip (ticket/fees/T-bill/slice/net/hands-on/net-per-hour/pays-from), 9 steps incl. a Budget step |
| rank 3 (house) | **10** | verdict+net combined in one column (`SKIP $0 on $5,000 · $0.00/h`) | side "Out-of-sample check" panel on the cover |
| rank 6 | **16** | verdict column `THIN +$24.56 / $27.26 drop − $2.70 fees` + Net per hour column | (not fetched) |
| rank 8 | **15** | side detail panel with worked value + farm-plan net waterfall | worked value + farm-plan net waterfall |
| **v7 (ours)** | **10** | Net/h + Verdict badge only; plan steps/cost/time only in the detail view (screenshot 2); the 3×3 net grid computed but never displayed | model breakdown (equation list, complete), farm verdict text, 6-step plan, comparables, "What moves this value" |

What v8 takes from this, and what it does not:

- **Taken:** the farm-plan column (rank 2 — the only top entry with one),
  the net decomposition strip and the 3×3 net grid in the detail view
  (rank 2 shot 2, rank 8 shot 2). All three use data already shipped in
  data.js; no new model field was needed.
- **Not taken:** reformatting the model breakdown into rank 2's running-total
  table — ours is already a complete worked value (TVL → peer multiple →
  fitted → odds → expected value + range + rank range) as an equation list;
  reformatting adds bytes for no new evidence. The verdict-cell drop/fees
  breakdown (ranks 1/6) is a v9 candidate, not v8 (see §3).
- **Not comparable:** the top entries' numeric evidence (rank 1 FWD x2.53,
  Brier 0.215; rank 6 FWD x2.55, Brier 0.178) cannot be compared to ours
  (LOO x3.40 / FWD x3.01, Brier 0.229) — their walk-forward splits, flat
  baselines (rank 1 flat x4.37 vs ours x5.07–5.29) and calibration sets
  (rank 6 fits on 94 traded tokens, we fit on 128) all differ. No model
  conclusion follows from cross-entry numbers; the v5 ceiling finding stands
  and the model stays frozen.

## 2. What v8 changes (all in `dashboard/app.js`; model, board, data frozen)

- `valOf`: `prob`/`fitted` sort keys replaced by `plan` (sorts by
  `farm_cost_usd`). The two columns are gone, so their sort keys are dead.
- Cover header: `Token prob.` and `Fitted mcap` removed; `Farm plan` added
  after `Expected value`. Column order is now Rank, Protocol, TVL, 7d, Age,
  Expected value, Farm plan, Net/h, Verdict.
- Cover row: Expected value sub-line is now `fitted $90.2M · 72%` (was the
  value range `$41–$98M`). The per-row range leaves the cover table — it
  stays in the detail view's Model breakdown and in the evidence band's
  range-honesty table. The Farm plan cell is `6 steps · $21.49` /
  `1.5 h · 30 d hold`.
- `planHours(r)`: hands-on time of the model plan, derived from the step
  texts in `farmSteps`: 5 + 15 + 10 min fixed, 10 min a week for
  ceil(hold/7) weeks, 10 min to claim; the hold itself is not work.
  30 d → 1.5 h, 45 d → 1.8 h, 60 d → 2.2 h. **Not** `sandbox_hours`
  (2.33 h): that is the live scenario's hours (1 h + 10 min/week × 8
  weeks), not the model plan's — using it for the plan column would have
  been wrong.
- Caption and the model panel's Farm verdict paragraph now name the Plan
  column and what it is.
- Detail view: `kv()` helper + net strip in the Farm verdict section:
  Gas (`farm_cost_usd − tbill_usd`), T-bill, Expected value, Net (total,
  gold), Hands-on (`planHours`), Net per hour (`farm_net_usd /
  planHours`). Capital is not repeated in the strip — it is already in the
  Farm plan header and in the Model breakdown.
- Detail view: `Net at other sizes` section after the Farm plan, guarded by
  `sandbox_net.length === 9`: a 3×3 `table.ev` (deposits $1,000/$5,000/
  $25,000 × drops 5%/10%/20%, 8 weeks), values from `row.sandbox_net`
  in deposit-major order, signed `+$x.xx` / `−$x.xx`. The note states the
  $3.10 gas and 4% T-bill and that it is the live-scenario formula. The
  deposit/drop/week constants are hard-coded to match `SANDBOX_DEPOSITS`,
  `SANDBOX_DROPS`, `SANDBOX_WEEKS` in `lib/model.ts` — if those change,
  this section must change with them.

## 3. What was considered and rejected

- **Model tuning (again).** The candidates list in data.js shows
  `logTVL + logTVL^2` (mean miss 3.27) and `category k=64 x (1 + growth)`
  (3.29) with lower mean misses than the adopted `logTVL only` (3.36) — but
  neither beats logTVL-only on all four blind tests (the quadratic wins LOO
  and forward but loses both split-halves), so both were correctly rejected
  by the "kept only if it beats on all four" rule. Rank 1's "+ size curve"
  and "+ category effect · ridge 64" do not change this: their numbers are
  on different splits (see §1). The brief forbids model tuning; the model
  stays frozen.
- **More cover rows via tighter rows.** Rank 6 shows 16 rows with ~33px
  rows; ours are 39px. v7's density lever (0 → 10 rows) did not measurably
  pay off, so a second density iteration is the same kind of lever with a
  smaller expected effect. Not built.
- **Verdict-cell drop/fees breakdown on the cover** (ranks 1/6 show
  `$27.26 drop − $2.70 fees` under the verdict). Real, but it would widen
  the Verdict column by ~40px and the byte budget (§5) had no room for it
  alongside the plan column. **v9 candidate.**
- **A "terms that won both tests" KPI** (rank 6 shows `2 of 5 · 5 of 5`).
  Compact, but it duplicates the fitted-value table already on the cover.
  Not built.
- **Flattering the live scenario.** The top rows still show `Skip` under
  the default live scenario ($5,000/10%/8wk) while the model's verdict is
  `Farm` — the same tension v7 documented. Changing the scenario defaults
  to flatter the top rows would be dishonest; left as is. The new grid
  makes the same tension visible in the detail view (USDD's grid is
  8 negative cells and one positive), which is the honest form of it.

## 4. Local validation (all against the v8 build in `out/`)

- **Counts:** 198 board rows, 40/40 watchlist, integrity 198 + 91 + 416 +
  53 = 758 of 758. **8/8 self-checks pass** (watchlist, table =
  board.json, totals equal $1,461,442,866 implied, checksum 3c766a58,
  ledger, placebo term rejected, off-list, no names hardcoded).
- **Plan column (all 198 rows, 0 anomalies):** cost $17.16–$25.66; hours
  1.5 (30 d), 1.8 (45 d), 2.2 (60 d); every row has a 9-value
  `sandbox_net`. Spot-checks by hand: Sentora $21.49 = gas $21.00 +
  T-bill $0.49; Nonce Capital $25.66 = gas $25.00 + T-bill $0.66
  (capital $100, hold 60 d); Upshift $17.33 = gas $17.00 + T-bill $0.33.
- **Strip (USDD, rank 5):** Gas $21.00, T-bill $0.49, Expected value $354,
  Net +$332.57, Hands-on 1.5 h, Net per hour $221.71 (= 332.57/1.5).
- **Grid (USDD):** $1,000: −$7.56/−$5.88/−$2.53; $5,000: −$25.40/
  −$17.02/−$0.25; $25,000: −$114.61/−$72.69/+$11.15 — exactly
  `sandbox_net`, in deposit-major order.
- **Render (Playwright, Chromium, 1280×1024, 0 JS errors on all shots):**
  cover shows 10 rows fully visible (11th peeking) with the Farm plan
  column on every row; no horizontal overflow in any table-wrap (board
  wrap 1214 = 1214); filtered view (Risk Curators + watchlist) shows 12
  rows with the Plan column; detail dialog sections in order: Model
  breakdown, Farm verdict — Farm (+ strip), Farm plan (6 steps),
  Net at other sizes (+ grid), Nearest launched comparables,
  What moves this value.
- **Sort:** clicking the `Farm plan` header re-sorts by plan cost
  (descending: $25.66 rows first — Armitage, Bittensor dTAO, Galaxy
  Curation, Nonce Capital, Theo Network thUSD); default sort by implied
  value is unchanged (Sentora, Steakhouse, Gauntlet, Veda, USDD).
- **Determinism:** `build-dossier.ts` run twice → byte-identical
  `out/dossier.json` (1,433,959 bytes).

## 5. Byte budget — the 64KB dossier-text cap

- v7 dossier text: 63,490 bytes (headroom 2,046). v8: **65,143 bytes
  (headroom 393), no `[Cut at` line.** app.js 52,943 → 54,596 bytes
  (+1,653 net). The budget was the binding constraint: the first cut of
  the v8 code projected to 65,472 bytes (64 headroom), so ~330 bytes were
  trimmed without losing evidence — shortened file-header and planHours
  comments, dropped the redundant `Capital` strip row, shortened strip
  labels, shortened the grid heading/note, and built the grid header from
  a mapped array. Do not add more cover/detail code without trimming
  elsewhere first.
- `build-dossier.ts` (new, in repo root): rebuilds `out/dossier.json`
  from `out/dashboard/` + `out/screenshots/` with the same caps main.ts
  uses. main.ts needs the sealed snapshot at `/input/snapshot.json`,
  which is not present locally; the v8 changes are dashboard-only, so
  the dossier step is re-runnable on its own. Run: `node
  build-dossier.ts`. `out/` is gitignored; `out2/` is a stale v6-era
  artifact — v7 did not touch it and neither does v8.

## 6. What the main agent still has to do (submit path)

1. **Push the dashboard text** — one MCP push (GitHub writes need fresh
   approval per call; batch into one call if possible): `dashboard/app.js`
   only (app.css and index.html unchanged). Or upload via the device
   browser, which already has a durable allow grant.
2. **Upload the 3 screenshots** via the device browser (GitHub password
   login, not Google): `screenshots/1-board.png` (349,030 B),
   `2-detail.png` (324,795 B), `3-filtered.png` (358,596 B) — these are
   the v8 shots; `out/` holds the same files plus the rebuilt
   `dossier.json`.
3. **Commit** on branch `v8` (dashboard/app.js, the 3 screenshots,
   build-dossier.ts, v8-experiments.md). `v8-top/` stays untracked
   (research material). Do NOT commit `out/` (gitignored) or touch
   `out2/`.
4. **Submit** with the proven flags (`--mcp none --provider meta --effort
   default --harness-version 1.3`, model muse-spark-1.3, sign with
   `~/workspace/makefun/wallet.json`, redact phones/emails, stop if any fee
   prompt appears). Pre-check must be **0 failures against the final HEAD**
   before submitting — the bundle must include ALL author sessions across
   versions (v5 lesson: `--session` names after a `--dry-run` check; if
   `--repo` is a /tmp clone, pass `--context /home/hatch/AGENTS.md`). Use
   `--repo-url`, never `--source` (v7 lesson: `--source` fails with
   freshness_missing). Use full 40-character shas everywhere. Do NOT
   re-download the kit (kit level 94 vs site 97 — ignore, decided
   2026-12-03).
5. **Measure:** the dev score after submission is the only measurement for
   this lever — there is no local dev-score harness. Expectation: a gain
   from the farm-plan column + strip + grid, by analogy with v6's +0.0162
   presentation gain; the size is not predictable locally. This would be
   the 7th of 10 quota (4 left after). If the score does not move, the next
   candidate is the verdict-cell drop/fees breakdown (§3), not model
   tuning. Final version lock by 2026-12-12; entries close 2026-12-14
   10:00 UTC.

## 7. Files ready for upload

- `dashboard/app.js` — the only text file changed (v8 branch, uncommitted;
  app.css/index.html unchanged).
- `screenshots/1-board.png`, `screenshots/2-detail.png`,
  `screenshots/3-filtered.png` — v8 shots, 1280×1024.
- `build-dossier.ts` — dossier rebuild tool (no snapshot needed).
- `v8-experiments.md` — this file.
- `out/dossier.json` — rebuilt, 65,143-byte text, no cut, deterministic.
  `out/board.json` / `out/data.js` are byte-identical to v7 (model frozen).
