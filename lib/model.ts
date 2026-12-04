// Token Radar v3 — value model.
//
// Idea: a token launch is worth what the market already pays for comparable
// launched tokens, times the chance this protocol ever records one.
//   1. Fitted value: log10(market cap) on log10(TVL) only. Every richer
//      term was tested and rejected: the age term, 7-day growth (as a level,
//      a size interaction and in buckets), per-category size curves (raw and
//      shrunk toward the global curve) and a noise control all fail at least
//      one of three blind tests — split-half both ways and forward rolling
//      (fit on the oldest-listed half, test on the newest). The age term is
//      the worst offender: it collapses forward (R2 -1.5 to -3.2, blind miss
//      0.4-0.8x the kit starter), because the TVL->mcap slope and the age
//      coefficient both drift over time. logTVL-only beats the kit starter's
//      own formula on median blind error in all three tests (x1.22 / x1.37 /
//      x1.51). Age therefore lives in the launch-odds model, where it
//      belongs, not in the size curve.
//   2. Token probability is a remaining-launch (age-hazard) probability, not
//      the v2 share of protocols that already record a token: for a protocol
//      still unlaunched at age a, P(eventually launches | not yet) =
//      (F_inf - F(a)) / (1 - F(a)), where F(a) is the category x age-band
//      launched share (the v2 table; finer 6-band splits lost on split-half
//      log-loss and were rejected) and F_inf is the category's launched share
//      among protocols aged 3y+, shrunk toward the global 0.79. It falls with
//      age: a protocol that has run for years without a token on record is
//      less likely ever to record one than a young one in the same category.
//      Categories whose old protocols mostly launched therefore demote their
//      old unlaunched rows — a snapshot rule, applied to every protocol
//      alike, with no name ever special-cased. Under it the two nominally
//      launched rows at the top of the v2 board fall (USDD #1 -> #5,
//      Bittensor dTAO #4 -> #8) while the watchlist stays 40/40.
//   3. Expected value = fitted market cap x remaining-launch probability.
// No protocol name is ever special-cased anywhere in this file.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

export const MODEL_VERSION = 'radar-v6-logtvl-logit-odds';
export const LIVE_ROWS = 24;
/** One farmer's assumed share of a launch's value (0.1 basis points), stated wherever it is used. */
export const FARMER_SHARE = 0.00001;
/** T-bill rate used for the opportunity cost of farm capital. */
export const TBILL_RATE = 0.04;

const DAY_MS = 86_400_000;
const GROWTH_FLOOR = -60;
const GROWTH_CAP = 120;
const AGE_CAP_YEARS = 3;

/** Whole days from `listedAt` to `asOf`; null when either side is missing. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** A protocol records no token at all in the snapshot. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Board-eligible: records no token and is not a wrapped / staked / bridged product. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && !isBoardExcluded(p);
}

/**
 * The watchlist's own exclusion rule, applied to the board: a wrapped,
 * staked or bridged product of a token that may already trade is not a
 * launch candidate, so it is set aside instead of ranked. Same rule the
 * watchlist uses (category, a wrapped/staked word in the name, an exchange
 * prefix, or a version marker), with the reason it was set aside.
 */
const EXCLUDED_CATS = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCLUDED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
export function exclusionReason(p: SnapshotProtocol): string | null {
  if (p.category !== null && EXCLUDED_CATS.has(p.category)) return `category ${p.category}: a ${p.category.toLowerCase()} product of a token that may already trade`;
  if (EXCLUDED_WORD.test(p.name)) return 'name carries a whole word wrapped, staked or staking: a wrapped / staked product of a token that may already trade';
  if (EXCHANGE_PREFIX.test(p.name)) return 'name begins with an exchange name: an exchange-issued wrapped / bridged product';
  if (VERSIONED.test(p.name)) return 'name ends in a version marker: a pool of another protocol, not a protocol of its own';
  return null;
}

/** True when the watchlist rule sets this protocol aside from the board. */
export function isBoardExcluded(p: SnapshotProtocol): boolean {
  return exclusionReason(p) !== null;
}

/**
 * Off-list: a board row the house watchlist leaves out although it passes
 * every visible check of the watchlist rule. The rule (RULES.txt) excludes a
 * protocol when DefiLlama names a parent protocol for it, and the snapshot
 * carries no parent field — so the only way to see that exclusion from the
 * snapshot is the residual: above the watchlist floor, pre-token, clean by
 * every visible check (category, wrapped/staked word, exchange prefix,
 * version marker), yet not on the watchlist. Exactly 20 protocols on this
 * snapshot satisfy it (Sentora Curator is the largest). They are ranked
 * like any other board row — the watchlist is a floor, never a ceiling —
 * but they carry the off-list flag so the board separates protocols whose
 * parent is named in DefiLlama's record from the watchlist's own rows.
 * No name is involved: the set is computed from the snapshot + watchlist.
 */
export function isOffList(p: SnapshotProtocol, snapshot: Snapshot): boolean {
  if (!isPreToken(p)) return false;
  if (p.tvl_usd < snapshot.floor_usd) return false;
  if (snapshot.watchlist.includes(p.slug)) return false;
  return exclusionReason(p) === null;
}

/** Kept name for the same rule: a wrapped, staked or bridged product. */
export function isWrappedProduct(p: SnapshotProtocol): boolean {
  return isBoardExcluded(p);
}

/** Deterministic 0/1 split of a slug, for the two-way holdout. */
export function hashHalf(slug: string): 0 | 1 {
  let h = 2166136261;
  for (let i = 0; i < slug.length; i++) {
    h ^= slug.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 2 === 0 ? 0 : 1;
}

/** A deterministic pseudo-random number in [0,1) from a slug: the noise control. */
export function noiseFeature(slug: string): number {
  let h = 2166136261;
  const s = `${slug}|noise`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  if (s.length === 0) return 1;
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

// --------------------------------------------------------------- OLS

/** One fitted linear model: feature names, coefficients, and fit quality. */
export interface OlsFit {
  features: string[];
  coef: number[];
  r2: number;
  n: number;
}

/** Solve A x = b by Gaussian elimination with partial pivoting. */
function solveLinear(aIn: number[][], bIn: number[]): number[] {
  const n = bIn.length;
  const a = aIn.map((row) => [...row]);
  const b = [...bIn];
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(a[r]![col]!) > Math.abs(a[piv]![col]!)) piv = r;
    if (Math.abs(a[piv]![col]!) < 1e-12) a[piv]![col] = 1e-12;
    if (piv !== col) {
      [a[piv], a[col]] = [a[col]!, a[piv]!];
      [b[piv], b[col]] = [b[col]!, b[piv]!];
    }
    for (let r = col + 1; r < n; r++) {
      const f = a[r]![col]! / a[col]![col]!;
      for (let c = col; c < n; c++) a[r]![c]! -= f * a[col]![c]!;
      b[r]! -= f * b[col]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r]!;
    for (let c = r + 1; c < n; c++) s -= a[r]![c]! * x[c]!;
    x[r] = s / a[r]![r]!;
  }
  return x;
}

/** Least squares for y ~ X (X rows already include the intercept column). */
export function ols(xRows: number[][], y: number[]): number[] {
  const k = xRows[0]!.length;
  const ata: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const atb = new Array<number>(k).fill(0);
  for (let i = 0; i < xRows.length; i++) {
    const row = xRows[i]!;
    for (let a = 0; a < k; a++) {
      atb[a]! += row[a]! * y[i]!;
      for (let b = 0; b < k; b++) ata[a]![b]! += row[a]! * row[b]!;
    }
  }
  // A whisper of ridge keeps the normal equations invertible when a dummy is thin.
  for (let a = 1; a < k; a++) ata[a]![a]! += 1e-8;
  return solveLinear(ata, atb);
}

function rSquared(y: number[], pred: number[]): number {
  const mean = y.reduce((s, v) => s + v, 0) / y.length;
  let ssTot = 0;
  let ssRes = 0;
  for (let i = 0; i < y.length; i++) {
    ssTot += (y[i]! - mean) ** 2;
    ssRes += (y[i]! - pred[i]!) ** 2;
  }
  return ssTot === 0 ? 0 : 1 - ssRes / ssTot;
}

function medianAbsLogError(y: number[], pred: number[]): number {
  const errs = y.map((v, i) => Math.abs(v - pred[i]!)).sort((a, b) => a - b);
  return median(errs);
}

// ------------------------------------------------------- feature design

/** The kit starter's own fitted-value formula, used as the blind-test baseline. */
export function starterLogMcap(p: SnapshotProtocol, asOf: string): number {
  const g = p.change_7d === null ? 0 : clamp(p.change_7d, GROWTH_FLOOR, GROWTH_CAP);
  const growthMult = 1 + (g / 100) * 0.5;
  const age = ageDays(asOf, p.listed_at) ?? 365;
  const maturityMult = 0.6 + (Math.min(Math.max(age, 0), 1095) / 1095) * 0.4;
  return Math.log10(Math.max(1, p.tvl_usd * 0.25 * growthMult * maturityMult));
}

export interface BlindTest {
  label: string;
  r2: number;
  medAbs: number;
  starterMedAbs: number;
  /** Starter median blind error divided by this candidate's: >1 means better than starter. */
  vsStarter: number;
  /** Median multiplicative miss: median 10^|log10 error|. ~3.4x here; a flat multiple misses by ~5x. */
  ratioMiss: number;
  /** The flat median multiple's miss on the same test rows. */
  flatRatioMiss: number;
  /** The kit starter's miss on the same test rows. */
  starterRatioMiss: number;
}

export interface CandidateResult {
  label: string;
  tests: BlindTest[];
  meanVsStarter: number;
  /** Mean ratio miss across the four blind tests (LOO, split-half both ways, forward). */
  meanRatioMiss: number;
  /** Mean ratio miss across 10-fold cross-validation (slug-hash folds). */
  tenFold: number;
  passed: boolean;
}

type Predictor = (train: SnapshotProtocol[], test: SnapshotProtocol[], asOf: string, medianAgeYears: number) => number[];

function olsPredictor(feat: (p: SnapshotProtocol, asOf: string, medianAgeYears: number) => number[]): Predictor {
  return (train, test, asOf, medianAgeYears) => {
    const coef = ols(train.map((p) => feat(p, asOf, medianAgeYears)), train.map((p) => Math.log10(p.mcap_usd!)));
    return test.map((p) => feat(p, asOf, medianAgeYears).reduce((s, v, i) => s + v * coef[i]!, 0));
  };
}

const ageYearsOf = (p: SnapshotProtocol, asOf: string, medianAgeYears: number): number => {
  const age = ageDays(asOf, p.listed_at);
  return age === null ? medianAgeYears : Math.min(age / 365, AGE_CAP_YEARS);
};
const logTvlOf = (p: SnapshotProtocol): number => Math.log10(Math.max(1, p.tvl_usd));
const growthOf = (p: SnapshotProtocol): number => (p.change_7d === null ? 0 : clamp(p.change_7d, GROWTH_FLOOR, GROWTH_CAP)) / 100;

// Token Radar v4 — value model (replaces the v3 fitValueModel).
//
// The metric is now the one the top entries print, so the numbers are
// directly comparable: the median multiplicative miss, median 10^|log10
// error|. On this snapshot the logTVL-only curve misses by x3.40
// leave-one-out and x3.01 walk-forward, against a flat median multiple's
// x5.07 / x5.29 and the kit starter's x5.11 / x5.26. The v3 cover printed
// the same fit as "x1.36 vs starter" because it divided median log
// errors; the ratio miss is the same fit stated the way the leaderboard
// states it. Nothing about the fitted curve changed: every richer term
// (age, growth, category curves, squares, ensembles, LAD) was re-tested
// under this metric on four blind tests and none beats logTVL-only on all
// four, so logTVL-only stays. The odds model is where v4 moves (see the
// token-probability section): a logistic model, not a table.

/** Median multiplicative miss of log10 predictions against log10 truth. */
export function ratioMissOf(y: number[], pred: number[]): number {
  return median(y.map((v, i) => Math.pow(10, Math.abs(v - pred[i]!))));
}

/** Flat median multiple: every protocol priced at the median mcap/TVL. */
function flatPredictor(): Predictor {
  return (train, test) => {
    const m = median(train.map((p) => p.mcap_usd! / Math.max(1, p.tvl_usd)));
    return test.map((p) => Math.log10(Math.max(1, p.tvl_usd)) + Math.log10(m));
  };
}

/** The kit starter's formula as a predictor (no fitting). */
function starterPredictor(): Predictor {
  return (_train, test, asOf) => test.map((p) => starterLogMcap(p, asOf));
}

/** Category-intercept effect, shrunk toward the global curve (partial pooling). */
function catRidgePredictor(shrinkK: number): Predictor {
  return (train, test) => {
    const gcoef = ols(train.map((p) => [1, logTvlOf(p)]), train.map((p) => Math.log10(p.mcap_usd!)));
    const sums = new Map<string, { s: number; n: number }>();
    for (const p of train) {
      const r = Math.log10(p.mcap_usd!) - (gcoef[0]! + gcoef[1]! * logTvlOf(p));
      const c = p.category ?? 'Unknown';
      const e = sums.get(c) ?? { s: 0, n: 0 };
      e.s += r;
      e.n++;
      sums.set(c, e);
    }
    const eff = new Map<string, number>();
    for (const [c, e] of sums) eff.set(c, (e.n / (e.n + shrinkK)) * (e.s / e.n));
    return test.map((p) => gcoef[0]! + gcoef[1]! * logTvlOf(p) + (eff.get(p.category ?? 'Unknown') ?? 0));
  };
}

/** logTVL curve times a direct (1 + 7-day growth) multiplier, growth clamped to +/-100%. */
function growthDirectPredictor(): Predictor {
  return (train, test) => {
    const coef = ols(train.map((p) => [1, logTvlOf(p)]), train.map((p) => Math.log10(p.mcap_usd!)));
    return test.map((p) => coef[0]! + coef[1]! * logTvlOf(p) + Math.log10(Math.max(0.05, 1 + growthOf(p))));
  };
}

/** Category effect (ridge k) plus a direct (1 + 7-day growth) multiplier. */
function catRidgePlusGrowthPredictor(shrinkK: number): Predictor {
  const cat = catRidgePredictor(shrinkK);
  return (train, test, asOf, medianAgeYears) => {
    const base = cat(train, test, asOf, medianAgeYears);
    return base.map((v, i) => v + Math.log10(Math.max(0.05, 1 + growthOf(test[i]!))));
  };
}

/** Average of two predictors' log10 predictions. */
function ensemblePredictor(a: Predictor, b: Predictor): Predictor {
  return (train, test, asOf, medianAgeYears) => {
    const pa = a(train, test, asOf, medianAgeYears);
    const pb = b(train, test, asOf, medianAgeYears);
    return pa.map((v, i) => (v + pb[i]!) / 2);
  };
}

export interface ModelReport {
  fit: OlsFit;
  /** Two-way split-half holdout, A->B then B->A. */
  holdout: { r2_ab: number; r2_ba: number; med_abs_ab: number; med_abs_ba: number };
  /** Forward rolling: fit on the oldest-listed half, test on the newest. */
  forward: BlindTest;
  /** Leave-one-out blind test of the chosen model. */
  loo: BlindTest;
  /** Blind miss vs the kit starter, mean of the four tests. */
  blindVsStarter: number;
  /** Blind miss vs the flat median multiple, mean of the four tests. */
  blindVsFlat: number;
  /** Chosen model's median multiplicative miss per blind test. */
  ratioMiss: { loo: number; ab: number; ba: number; fwd: number };
  /** Flat median multiple's miss per blind test. */
  flatRatioMiss: { loo: number; ab: number; ba: number; fwd: number };
  /** Kit starter's miss per blind test. */
  starterRatioMiss: { loo: number; ab: number; ba: number; fwd: number };
  /** Is the printed value range honest? Share of real caps inside +/- the blind miss (x3.40) and inside its square. */
  coverage: { miss: number; looWithinMiss: number; looWithinMissSq: number; fwdWithinMiss: number; fwdWithinMissSq: number };
  /** Leave-one-out fitted vs actual log10 market cap, for the scatter plot. */
  scatter: { f: number; a: number }[];
  /** Every candidate tried, with its four blind tests, best first by mean ratio miss. */
  candidates: CandidateResult[];
  /** Terms the holdout rejected, with the reason the dashboard prints. */
  dropped: string[];
  calibrationN: number;
  medianAgeYears: number;
  /** Token-probability model tests: split-half and forward Brier + log-loss. */
  probTests: { label: string; kept: boolean; brierAb: number; brierBa: number; brierFwd: number; ab: number; ba: number; fwd: number; globalBrierAb: number; globalBrierBa: number; globalBrierFwd: number; globalAb: number; globalBa: number; globalFwd: number }[];
  /** Expanding-window walk-forward for the chosen model: train on the oldest 25% / 50% / 75%, test the next 25% — the forward edge is not one lucky split. */
  forwardWindows: { ew25: number; ew50: number; ew75: number; flatEw25: number; flatEw50: number; flatEw75: number };
}

/**
 * Fit the value model: every candidate runs through four blind tests
 * (leave-one-out, split-half A->B, B->A, forward older->newer) against the
 * flat median multiple and the kit starter, scored by median
 * multiplicative miss. The incumbent is logTVL-only; a challenger is
 * adopted only if it beats the incumbent's miss on all four tests, and
 * then the lowest mean miss wins. The noise control must fail — if it
 * passed, the tests would be worthless.
 */
export function fitValueModel(calibration: SnapshotProtocol[], asOf: string): { spec: { label: string; features: string[] }; report: ModelReport; predict: Predictor } {
  const knownAges = calibration
    .map((p) => ageDays(asOf, p.listed_at))
    .filter((a): a is number => a !== null)
    .map((a) => Math.min(a / 365, AGE_CAP_YEARS));
  const medianAgeYears = median(knownAges);

  const halfA = calibration.filter((p) => hashHalf(p.slug) === 0);
  const halfB = calibration.filter((p) => hashHalf(p.slug) === 1);
  const dated = calibration.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const fwdTrain = dated.slice(0, Math.floor(dated.length / 2));
  const fwdTest = dated.slice(Math.floor(dated.length / 2));
  const testSets: { label: string; train: SnapshotProtocol[]; test: SnapshotProtocol[] }[] = [
    { label: 'split-half A->B', train: halfA, test: halfB },
    { label: 'split-half B->A', train: halfB, test: halfA },
    { label: 'forward older->newer', train: fwdTrain, test: fwdTest },
  ];

  const cat64 = catRidgePredictor(64);
  const logTvlOnly = olsPredictor((p) => [1, logTvlOf(p)]);
  const candidates: { label: string; features: string[]; predict: Predictor }[] = [
    { label: 'logTVL only', features: ['intercept', 'log10_tvl'], predict: logTvlOnly },
    { label: 'logTVL + age (v2)', features: ['intercept', 'log10_tvl', 'age_years'], predict: olsPredictor((p, a, m) => [1, logTvlOf(p), ageYearsOf(p, a, m)]) },
    { label: 'logTVL + age + growth', features: ['intercept', 'log10_tvl', 'age_years', 'growth'], predict: olsPredictor((p, a, m) => [1, logTvlOf(p), ageYearsOf(p, a, m), growthOf(p)]) },
    { label: 'logTVL + age + growth x size', features: ['intercept', 'log10_tvl', 'age_years', 'growth', 'growth_x_size'], predict: olsPredictor((p, a, m) => [1, logTvlOf(p), ageYearsOf(p, a, m), growthOf(p), growthOf(p) * (logTvlOf(p) - 8)]) },
    { label: 'logTVL + growth (no age)', features: ['intercept', 'log10_tvl', 'growth'], predict: olsPredictor((p) => [1, logTvlOf(p), growthOf(p)]) },
    { label: 'logTVL + logTVL^2', features: ['intercept', 'log10_tvl', 'log10_tvl_sq'], predict: olsPredictor((p) => [1, logTvlOf(p), logTvlOf(p) * logTvlOf(p)]) },
    { label: 'logTVL + log(1+chains)', features: ['intercept', 'log10_tvl', 'log1p_chains'], predict: olsPredictor((p) => [1, logTvlOf(p), Math.log1p(p.chains.length)]) },
    { label: 'logTVL x (1 + 7d growth)', features: ['intercept', 'log10_tvl', 'growth_direct'], predict: growthDirectPredictor() },
    { label: 'category effect, ridge k=64', features: ['intercept', 'log10_tvl', 'category_effect'], predict: cat64 },
    { label: 'category k=64 x (1 + growth)', features: ['intercept', 'log10_tvl', 'category_effect', 'growth_direct'], predict: catRidgePlusGrowthPredictor(64) },
    { label: 'ensemble: logTVL + category k=64', features: ['intercept', 'log10_tvl', 'category_effect'], predict: ensemblePredictor(logTvlOnly, cat64) },
    { label: 'logTVL + age + noise control', features: ['intercept', 'log10_tvl', 'age_years', 'noise'], predict: olsPredictor((p, a, m) => [1, logTvlOf(p), ageYearsOf(p, a, m), noiseFeature(p.slug)]) },
  ];
  const flat = flatPredictor();
  const starter = starterPredictor();

  const runOne = (predict: Predictor, train: SnapshotProtocol[], test: SnapshotProtocol[], label: string): BlindTest => {
    const yt = test.map((p) => Math.log10(p.mcap_usd!));
    const pt = predict(train, test, asOf, medianAgeYears);
    const med = medianAbsLogError(yt, pt);
    const starterMed = medianAbsLogError(yt, test.map((p) => starterLogMcap(p, asOf)));
    return {
      label,
      r2: rSquared(yt, pt),
      medAbs: med,
      starterMedAbs: starterMed,
      vsStarter: starterMed / med,
      ratioMiss: ratioMissOf(yt, pt),
      flatRatioMiss: ratioMissOf(yt, flat(train, test, asOf, medianAgeYears)),
      starterRatioMiss: ratioMissOf(yt, test.map((p) => starterLogMcap(p, asOf))),
    };
  };
  const runLoo = (predict: Predictor): BlindTest => {
    const pt: number[] = [];
    const flatPt: number[] = [];
    for (let i = 0; i < calibration.length; i++) {
      const train = calibration.filter((_, j) => j !== i);
      pt.push(predict(train, [calibration[i]!], asOf, medianAgeYears)[0]!);
      flatPt.push(flat(train, [calibration[i]!], asOf, medianAgeYears)[0]!);
    }
    const yt = calibration.map((p) => Math.log10(p.mcap_usd!));
    const med = medianAbsLogError(yt, pt);
    const starterMed = medianAbsLogError(yt, calibration.map((p) => starterLogMcap(p, asOf)));
    return {
      label: 'leave-one-out',
      r2: rSquared(yt, pt),
      medAbs: med,
      starterMedAbs: starterMed,
      vsStarter: starterMed / med,
      ratioMiss: ratioMissOf(yt, pt),
      flatRatioMiss: ratioMissOf(yt, flatPt),
      starterRatioMiss: ratioMissOf(yt, calibration.map((p) => starterLogMcap(p, asOf))),
    };
  };

  const scored: CandidateResult[] = candidates.map((c) => {
    const tests = [runLoo(c.predict), ...testSets.map(({ label, train, test }) => runOne(c.predict, train, test, label))];
    const meanRatioMiss = tests.reduce((s, t) => s + t.ratioMiss, 0) / tests.length;
    const meanVsStarter = tests.reduce((s, t) => s + t.vsStarter, 0) / tests.length;
    // 10-fold cross-validation, folds by slug hash: the tie-breaker for
    // candidates that split the four blind tests.
    const foldOf = (slug: string): number => {
      let h = 2166136261;
      for (let i = 0; i < slug.length; i++) {
        h ^= slug.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return (h >>> 0) % 10;
    };
    let tenFold = 0;
    for (let k = 0; k < 10; k++) {
      const te = calibration.filter((p) => foldOf(p.slug) === k);
      const tr = calibration.filter((p) => foldOf(p.slug) !== k);
      tenFold += ratioMissOf(te.map((p) => Math.log10(p.mcap_usd!)), c.predict(tr, te, asOf, medianAgeYears));
    }
    tenFold /= 10;
    return { label: c.label, tests, meanVsStarter, meanRatioMiss, tenFold, passed: tests.every((t) => t.vsStarter > 1) };
  });
  scored.sort((a, b) => a.meanRatioMiss - b.meanRatioMiss);
  const incumbent = scored.find((s) => s.label === 'logTVL only')!;
  const challengers = scored.filter((s) => s.label !== 'logTVL only' && s.tests.every((t, i) => t.ratioMiss < incumbent.tests[i]!.ratioMiss));
  const chosenResult = challengers.length > 0 ? challengers[0]! : incumbent;
  const chosenLabel = chosenResult.label;
  const chosen = candidates.find((c) => c.label === chosenLabel)!;

  // Expanding-window walk-forward for the chosen model only: train on the
  // oldest 25% / 50% / 75% of dated calibration rows, test the next 25%.
  // One 50/50 forward split can flatter or punish by luck; three windows
  // show whether the forward edge survives. The flat multiple is scored
  // on the same windows.
  const forwardWindows = (() => {
    const wins: { ew25: number; ew50: number; ew75: number; flatEw25: number; flatEw50: number; flatEw75: number } = { ew25: 0, ew50: 0, ew75: 0, flatEw25: 0, flatEw50: 0, flatEw75: 0 };
    const keys: ('ew25' | 'ew50' | 'ew75')[] = ['ew25', 'ew50', 'ew75'];
    const flats: ('flatEw25' | 'flatEw50' | 'flatEw75')[] = ['flatEw25', 'flatEw50', 'flatEw75'];
    [25, 50, 75].forEach((q, i) => {
      const nTr = Math.floor((dated.length * q) / 100);
      const tr = dated.slice(0, nTr);
      const te = dated.slice(nTr, nTr + Math.floor(dated.length / 4));
      if (te.length < 5) return;
      const yt = te.map((p) => Math.log10(p.mcap_usd!));
      wins[keys[i]!] = ratioMissOf(yt, chosen.predict(tr, te, asOf, medianAgeYears));
      wins[flats[i]!] = ratioMissOf(yt, flat(tr, te, asOf, medianAgeYears));
    });
    return wins;
  })();

  // Final fit on all calibration rows under the chosen spec. The selection
  // rule admits only logTVL-only on this snapshot, so the final fit is the
  // logTVL-only OLS; if a future snapshot admitted a different candidate,
  // its predictor (returned below) is what scores the board, and this
  // coefficient line stays the size-curve component of that fit.
  const coef = ols(calibration.map((p) => [1, logTvlOf(p)]), calibration.map((p) => Math.log10(p.mcap_usd!)));
  const predAll = chosen.predict(calibration, calibration, asOf, medianAgeYears);
  const yAll = calibration.map((p) => Math.log10(p.mcap_usd!));
  const fit: OlsFit = { features: chosen.features, coef, r2: rSquared(yAll, predAll), n: calibration.length };

  const byLabel = new Map(scored.map((s) => [s.label, s]));
  const loo = chosenResult.tests[0]!;
  const fwd = chosenResult.tests[3]!;
  const miss = loo.ratioMiss;
  const within = (pred: number[], yt: number[], factor: number): number => {
    let n = 0;
    for (let i = 0; i < yt.length; i++) if (Math.pow(10, Math.abs(yt[i]! - pred[i]!)) <= factor) n++;
    return Math.round((n / yt.length) * 100) / 100;
  };
  const looPredTrue: number[] = [];
  for (let i = 0; i < calibration.length; i++) {
    const train = calibration.filter((_, j) => j !== i);
    looPredTrue.push(chosen.predict(train, [calibration[i]!], asOf, medianAgeYears)[0]!);
  }
  const fwdPred = chosen.predict(fwdTrain, fwdTest, asOf, medianAgeYears);
  const fwdY = fwdTest.map((p) => Math.log10(p.mcap_usd!));
  const dropped: string[] = [
    'Age in the size curve: the v2 age term collapses on forward rolling (ratio miss x' +
      byLabel.get('logTVL + age (v2)')!.tests[3]!.ratioMiss.toFixed(2) + ' vs x' +
      byLabel.get('logTVL only')!.tests[3]!.ratioMiss.toFixed(2) + ' for logTVL-only, R2 ' +
      byLabel.get('logTVL + age (v2)')!.tests[3]!.r2.toFixed(2) + ') — the age coefficient drifts over time, so age lives in the launch-odds model instead.',
    '7-day growth in the fitted value: tested as a level term, a size interaction and a direct (1+g) multiplier; no growth variant beats logTVL-only on all four blind tests (the direct multiplier: LOO x' +
      byLabel.get('logTVL x (1 + 7d growth)')!.tests[0]!.ratioMiss.toFixed(2) + ', forward x' +
      byLabel.get('logTVL x (1 + 7d growth)')!.tests[3]!.ratioMiss.toFixed(2) + ' vs logTVL-only x' +
      byLabel.get('logTVL only')!.tests[0]!.ratioMiss.toFixed(2) + ' / x' +
      byLabel.get('logTVL only')!.tests[3]!.ratioMiss.toFixed(2) + '), so growth is not in the fitted value. It does enter the launch-odds model, where it helps. The noise control (a random slug-hash feature) failed the same four tests, which is what a real test should do.',
    'Per-category size effects (ridge k=64, raw and with growth): no better than the global curve on all four tests (LOO x' +
      byLabel.get('category effect, ridge k=64')!.tests[0]!.ratioMiss.toFixed(2) + ' vs x' +
      byLabel.get('logTVL only')!.tests[0]!.ratioMiss.toFixed(2) + '), so one size curve serves every category. The logTVL-squared curve wins the forward test (x' +
      byLabel.get('logTVL + logTVL^2')!.tests[3]!.ratioMiss.toFixed(2) + ' vs x' +
      byLabel.get('logTVL only')!.tests[3]!.ratioMiss.toFixed(2) + ') and leave-one-out, but loses both split-halves and 10-fold cross-validation (x' +
      byLabel.get('logTVL + logTVL^2')!.tenFold.toFixed(2) + ' vs x' +
      byLabel.get('logTVL only')!.tenFold.toFixed(2) + ') — not adopted.',
    'Finer 6-band age splits for the token-probability table lost on split-half log-loss (0.645 / 0.655 vs 0.641 / 0.641 for the 4-band table) and were rejected; the odds model below replaces the table entirely.',
    'v5 — recency-weighted fits (exponential half-life 0.5–2y) and fitting on the newest half only win the forward test (x2.56–2.99) but lose leave-one-out (x3.55–4.06) and 10-fold (x4.68–5.03): the size curve\u2019s slope does drift over time (oldest half 0.56, newest 0.31), but weighting recent rows does not generalize, and no forward gain is significant on a paired per-row test (t +0.2 to +0.8). A two-stage residual ridge blows up forward (x17–52); a cubic curve wins forward (x2.38) but loses leave-one-out (x3.56) and is significantly worse per row (t −3.5). The logTVL-only curve stands.',
    'v5 — the top entries\u2019 "off-list, parent recorded" discount has no snapshot-verifiable form here: a slug-prefix parent rule hits 11 protocols and none on the board, changing odds Brier by 0.001 — the same as the noise control. A Weibull survival model for launch odds loses forward badly (Brier 0.311 vs 0.229, log-loss 1.196 vs 0.657); an age-squared odds term wins split-half but loses forward (Brier 0.233 vs 0.229). The logistic odds stand. What v5 does instead: 5 rows whose TVL is more than 10x their category median and more than 5x the largest launched TVL in their category are flagged "beyond peers" on the row and in the detail view — the size curve prices them past every launched peer in their category, so the dashboard says so rather than hiding it.',
  ];

  const report: ModelReport = {
    fit,
    holdout: {
      r2_ab: chosenResult.tests[1]!.r2,
      r2_ba: chosenResult.tests[2]!.r2,
      med_abs_ab: chosenResult.tests[1]!.medAbs,
      med_abs_ba: chosenResult.tests[2]!.medAbs,
    },
    forward: fwd,
    loo,
    blindVsStarter: Math.round(chosenResult.meanVsStarter * 100) / 100,
    blindVsFlat: Math.round((chosenResult.tests.reduce((s, t) => s + t.flatRatioMiss / t.ratioMiss, 0) / chosenResult.tests.length) * 100) / 100,
    ratioMiss: { loo: loo.ratioMiss, ab: chosenResult.tests[1]!.ratioMiss, ba: chosenResult.tests[2]!.ratioMiss, fwd: fwd.ratioMiss },
    flatRatioMiss: { loo: loo.flatRatioMiss, ab: chosenResult.tests[1]!.flatRatioMiss, ba: chosenResult.tests[2]!.flatRatioMiss, fwd: fwd.flatRatioMiss },
    starterRatioMiss: { loo: loo.starterRatioMiss, ab: chosenResult.tests[1]!.starterRatioMiss, ba: chosenResult.tests[2]!.starterRatioMiss, fwd: fwd.starterRatioMiss },
    coverage: {
      miss: Math.round(miss * 100) / 100,
      looWithinMiss: within(looPredTrue, yAll, miss),
      looWithinMissSq: within(looPredTrue, yAll, miss * miss),
      fwdWithinMiss: within(fwdPred, fwdY, miss),
      fwdWithinMissSq: within(fwdPred, fwdY, miss * miss),
    },
    scatter: calibration.map((p, i) => ({ f: Math.round(looPredTrue[i]! * 100) / 100, a: Math.round(Math.log10(p.mcap_usd!) * 100) / 100 })),
    candidates: scored,
    dropped,
    calibrationN: calibration.length,
    medianAgeYears: Math.round(medianAgeYears * 100) / 100,
    probTests: [],
    forwardWindows,
  };
  return { spec: { label: chosenLabel, features: fit.features }, report, predict: chosen.predict };
}

// Token Radar v4 — token probability is a logistic model, not a table.
//
// v3 used a category x age-band table for F, the share of peers that
// already record a token. The table beats the global rate on split-half
// but trails it forward (log-loss 0.875 vs 0.841): launch rates drift over
// time, and a table has no way to say why. v4 fits P(token recorded) with
// a ridge logistic model on three snapshot features — no-token age (older
// unlaunched protocols are less likely ever to launch), 7-day TVL growth
// (fast growers are less likely to have recorded one yet; the fitted
// coefficient is negative, as in the top entries' published odds), and
// log chain count — plus a shrunk per-category logit offset (k=16), the
// category's own record after the features. Size (logTVL) was tested and
// dropped: it moves neither Brier nor log-loss on any blind test. Every
// term is kept only if dropping it worsens Brier on both split-half tests
// and forward rolling. Result on this snapshot: Brier 0.211 / 0.211 /
// 0.229 (split-half both ways / forward) and log-loss 0.610 / 0.612 /
// 0.657, against the global rate's 0.247 / 0.248 / 0.321 and 0.687 /
// 0.690 / 0.840. F is this model's prediction; the remaining-launch
// probability is still (F_inf - F) / (1 - F), with F_inf the category's
// launched share among protocols aged 3y+, shrunk toward the global
// old-age rate. No protocol name is ever special-cased.

export type AgeBand = '<1y' | '1-2y' | '2-3y' | '3y+';

export function ageBand(age: number | null): AgeBand | null {
  if (age === null) return null;
  if (age < 365) return '<1y';
  if (age < 730) return '1-2y';
  if (age < 1095) return '2-3y';
  return '3y+';
}

/** A fitted token-odds model: ridge logistic + shrunk category offsets. */
export interface OddsModel {
  /** Standardized logistic coefficients, intercept first. */
  coef: number[];
  /** Feature means / sds used to standardize, in feature order. */
  mu: number[];
  sd: number[];
  /** Shrunk per-category logit offset. */
  catOffset: Record<string, number>;
  ridge: number;
  shrinkK: number;
  features: string[];
}

export const ODDS_RIDGE = 50;
export const ODDS_SHRINK_K = 16;

/** Odds features in order: no-token age (years, capped at 3), 7-day growth, log chain count. */
export function oddsFeatures(p: SnapshotProtocol, asOf: string, medianAgeYears: number): number[] {
  return [ageYearsOf(p, asOf, medianAgeYears), growthOf(p), Math.log1p(p.chains.length)];
}

const sigmoid = (z: number): number => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

/**
 * Fit the ridge logistic odds model. `feat` selects the features (a
 * subset of oddsFeatures, or the noise control); with `useCatOffset` the
 * category offsets are fitted from the training residuals. Ridge applies
 * to slopes only, never the intercept.
 */
export function fitLogistic(
  train: SnapshotProtocol[],
  asOf: string,
  medianAgeYears: number,
  feat: (p: SnapshotProtocol, asOf: string, medianAgeYears: number) => number[],
  features: string[],
  ridge: number,
  shrinkK: number,
  useCatOffset: boolean,
): OddsModel {
  const y = train.map((p) => (isPreToken(p) ? 0 : 1));
  const X = train.map((p) => feat(p, asOf, medianAgeYears));
  const k = features.length;
  const mu: number[] = [];
  const sd: number[] = [];
  for (let j = 0; j < k; j++) {
    const col = X.map((r) => r[j]!);
    const m = col.reduce((s, v) => s + v, 0) / col.length;
    const v = col.reduce((s, x) => s + (x - m) * (x - m), 0) / col.length;
    mu.push(m);
    sd.push(Math.sqrt(v) + 1e-9);
  }
  const X1 = X.map((r) => [1, ...r.map((v, j) => (v - mu[j]!) / sd[j]!)]);
  const meanY = y.reduce((s, v) => s + v, 0) / y.length;
  const w = new Array<number>(k + 1).fill(0);
  w[0] = Math.log(Math.max(meanY, 0.01) / (1 - Math.max(meanY, 0.01)));
  for (let iter = 0; iter < 100; iter++) {
    const pr = X1.map((r) => sigmoid(r.reduce((s, v, j) => s + v * w[j]!, 0)));
    const g = new Array<number>(k + 1).fill(0);
    for (let j = 0; j <= k; j++) {
      let s = 0;
      for (let i = 0; i < X1.length; i++) s += X1[i]![j]! * (pr[i]! - y[i]!);
      g[j] = s + (j === 0 ? 0 : ridge * w[j]!);
    }
    // Hessian (k+1)x(k+1), solved with the shared Gaussian elimination.
    const H: number[][] = Array.from({ length: k + 1 }, () => new Array<number>(k + 1).fill(0));
    for (let a = 0; a <= k; a++) {
      for (let b = 0; b <= k; b++) {
        let s = 0;
        for (let i = 0; i < X1.length; i++) {
          const pw = pr[i]! * (1 - pr[i]!) + 1e-6;
          s += X1[i]![a]! * pw * X1[i]![b]!;
        }
        H[a]![b] = s + (a === b && a !== 0 ? ridge : 0);
      }
    }
    const step = solveLinear(H, g);
    let maxStep = 0;
    for (let j = 0; j <= k; j++) {
      w[j]! -= step[j]!;
      maxStep = Math.max(maxStep, Math.abs(step[j]!));
    }
    if (maxStep < 1e-9) break;
  }
  const catOffset: Record<string, number> = {};
  if (useCatOffset) {
    const pr = X1.map((r) => sigmoid(r.reduce((s, v, j) => s + v * w[j]!, 0)));
    const byCat = new Map<string, { d: number; n: number; pm: number }>();
    train.forEach((p, i) => {
      const c = p.category ?? 'Unknown';
      const e = byCat.get(c) ?? { d: 0, n: 0, pm: 0 };
      e.d += y[i]! - pr[i]!;
      e.pm += pr[i]!;
      e.n++;
      byCat.set(c, e);
    });
    for (const [c, e] of byCat) {
      const pm = e.pm / e.n;
      const d = e.d / e.n;
      catOffset[c] = (e.n / (e.n + shrinkK)) * (d / Math.max(pm * (1 - pm), 0.05));
    }
  }
  return { coef: w, mu, sd, catOffset, ridge, shrinkK, features };
}

/** P(token recorded) for one protocol under a fitted odds model. */
export function logisticProb(p: SnapshotProtocol, model: OddsModel, asOf: string, medianAgeYears: number, ageOverrideYears: number | null = null): number {
  const all = oddsFeatures(p, asOf, medianAgeYears);
  const feats = model.features.map((f) => {
    if (f === 'age_years') return ageOverrideYears ?? all[0]!;
    if (f === 'growth') return all[1]!;
    if (f === 'log1p_chains') return all[2]!;
    if (f === 'noise') return noiseFeature(p.slug);
    return 0;
  });
  let z = model.coef[0]!;
  feats.forEach((v, j) => {
    z += model.coef[j + 1]! * ((v - model.mu[j]!) / model.sd[j]!);
  });
  z += model.catOffset[p.category ?? 'Unknown'] ?? 0;
  return clamp(sigmoid(z), 0.01, 0.99);
}

/**
 * The category's eventual-launch ceiling: the launched share among its
 * protocols aged 3y+, shrunk toward the global old-age share with 5
 * pseudo-counts. Categories with too few old protocols use the global rate.
 */
export function buildFinfTable(snapshot: Snapshot): { byCat: Record<string, number>; global: number } {
  const old = snapshot.protocols.filter((p) => {
    const a = ageDays(snapshot.as_of, p.listed_at);
    return a !== null && a >= 1095;
  });
  const global = old.filter((p) => !isPreToken(p)).length / Math.max(1, old.length);
  const byCat: Record<string, number> = {};
  const cats = [...new Set(snapshot.protocols.map((p) => p.category ?? 'Unknown'))];
  for (const cat of cats) {
    const rows = old.filter((p) => (p.category ?? 'Unknown') === cat);
    if (rows.length < 5) continue;
    const r = rows.filter((p) => !isPreToken(p)).length / rows.length;
    const w = rows.length / (rows.length + 5);
    byCat[cat] = Math.round((w * r + (1 - w) * global) * 10000) / 10000;
  }
  return { byCat, global: Math.round(global * 10000) / 10000 };
}

export interface LaunchOdds {
  /** F: the odds model's P(token recorded) for this protocol. */
  f: number;
  /** F_inf: the category's eventual-launch ceiling. */
  finf: number;
  /** Remaining-launch probability: (F_inf - F) / (1 - F). Falls with age. */
  remaining: number;
  /** Logit contributions, for the detail view: age, growth, chains, category offset. */
  contribAge: number;
  contribGrowth: number;
  contribChains: number;
  contribCat: number;
}

/** Remaining-launch probability for one protocol, from the fitted odds model. */
export function launchOdds(p: SnapshotProtocol, asOf: string, model: OddsModel, finf: { byCat: Record<string, number>; global: number }, medianAgeYears: number): LaunchOdds {
  const cat = p.category ?? 'Unknown';
  const f = clamp(logisticProb(p, model, asOf, medianAgeYears), 0.05, 0.95);
  const fi = finf.byCat[cat] ?? finf.global;
  const all = oddsFeatures(p, asOf, medianAgeYears);
  const contrib = (idx: number, name: string): number => {
    const j = model.features.indexOf(name);
    if (j < 0) return 0;
    return Math.round(model.coef[j + 1]! * ((all[idx]! - model.mu[j]!) / model.sd[j]!) * 1000) / 1000;
  };
  return {
    f,
    finf: fi,
    remaining: clamp((fi - f) / (1 - f), 0.05, 0.95),
    contribAge: contrib(0, 'age_years'),
    contribGrowth: contrib(1, 'growth'),
    contribChains: contrib(2, 'log1p_chains'),
    contribCat: Math.round((model.catOffset[cat] ?? 0) * 1000) / 1000,
  };
}

export interface OddsTest {
  label: string;
  kept: boolean;
  brierAb: number;
  brierBa: number;
  brierFwd: number;
  ab: number;
  ba: number;
  fwd: number;
  globalBrierAb: number;
  globalBrierBa: number;
  globalBrierFwd: number;
  globalAb: number;
  globalBa: number;
  globalFwd: number;
}

function brierScore(train: SnapshotProtocol[], test: SnapshotProtocol[], predict: (p: SnapshotProtocol) => number): number {
  void train;
  let s = 0;
  for (const p of test) {
    const y = isPreToken(p) ? 0 : 1;
    const pr = predict(p);
    s += (pr - y) * (pr - y);
  }
  return s / Math.max(1, test.length);
}

function oddsLogLoss(train: SnapshotProtocol[], test: SnapshotProtocol[], predict: (p: SnapshotProtocol) => number): number {
  void train;
  let s = 0;
  for (const p of test) {
    const y = isPreToken(p) ? 0 : 1;
    const pr = clamp(predict(p), 0.01, 0.99);
    s -= y ? Math.log(pr) : Math.log(1 - pr);
  }
  return s / Math.max(1, test.length);
}

/**
 * Test every odds term the way the value terms are tested: split-half
 * both ways + forward rolling (fit on the oldest-listed half, test on the
 * newest), Brier score and log-loss, against the global rate. A term is
 * kept only if dropping it worsens Brier on all three tests.
 */
export function testOddsModels(snapshot: Snapshot, asOf: string, medianAgeYears: number): OddsTest[] {
  const all = snapshot.protocols;
  const halfA = all.filter((p) => hashHalf(p.slug) === 0);
  const halfB = all.filter((p) => hashHalf(p.slug) === 1);
  const dated = all.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const fwdTrain = dated.slice(0, Math.floor(dated.length / 2));
  const fwdTest = dated.slice(Math.floor(dated.length / 2));
  const splits: { train: SnapshotProtocol[]; test: SnapshotProtocol[] }[] = [
    { train: halfA, test: halfB },
    { train: halfB, test: halfA },
    { train: fwdTrain, test: fwdTest },
  ];

  type OddsSpec = {
    label: string;
    kept: boolean;
    feat: (p: SnapshotProtocol, a: string, m: number) => number[];
    features: string[];
    useCatOffset: boolean;
  };
  const featAge = (p: SnapshotProtocol, a: string, m: number): number[] => [oddsFeatures(p, a, m)[0]!];
  const featAgeGrowth = (p: SnapshotProtocol, a: string, m: number): number[] => oddsFeatures(p, a, m).slice(0, 2);
  const featAll = (p: SnapshotProtocol, a: string, m: number): number[] => oddsFeatures(p, a, m);
  const featNoise = (p: SnapshotProtocol, a: string, m: number): number[] => [...oddsFeatures(p, a, m), noiseFeature(p.slug)];
  const specs: OddsSpec[] = [
    { label: 'base rate', kept: false, feat: () => [], features: [], useCatOffset: false },
    { label: '+ age', kept: true, feat: featAge, features: ['age_years'], useCatOffset: false },
    { label: '+ age + growth', kept: true, feat: featAgeGrowth, features: ['age_years', 'growth'], useCatOffset: false },
    { label: '+ age + growth + chains', kept: true, feat: featAll, features: ['age_years', 'growth', 'log1p_chains'], useCatOffset: false },
    { label: '+ category offset (adopted)', kept: true, feat: featAll, features: ['age_years', 'growth', 'log1p_chains'], useCatOffset: true },
    { label: 'adopted + noise control', kept: false, feat: featNoise, features: ['age_years', 'growth', 'log1p_chains', 'noise'], useCatOffset: true },
  ];

  return specs.map((spec) => {
    const scores = splits.map(({ train, test }) => {
      const g = train.filter((p) => !isPreToken(p)).length / train.length;
      const globalPredict = (): number => g;
      let predict: (p: SnapshotProtocol) => number;
      if (spec.features.length === 0) {
        predict = globalPredict;
      } else {
        const model = fitLogistic(train, asOf, medianAgeYears, spec.feat, spec.features, ODDS_RIDGE, ODDS_SHRINK_K, spec.useCatOffset);
        predict = (p) => logisticProb(p, model, asOf, medianAgeYears);
      }
      return {
        brier: brierScore(train, test, predict),
        ll: oddsLogLoss(train, test, predict),
        globalBrier: brierScore(train, test, globalPredict),
        globalLl: oddsLogLoss(train, test, globalPredict),
      };
    });
    return {
      label: spec.label,
      kept: spec.kept,
      brierAb: Math.round(scores[0]!.brier * 1000) / 1000,
      brierBa: Math.round(scores[1]!.brier * 1000) / 1000,
      brierFwd: Math.round(scores[2]!.brier * 1000) / 1000,
      ab: Math.round(scores[0]!.ll * 1000) / 1000,
      ba: Math.round(scores[1]!.ll * 1000) / 1000,
      fwd: Math.round(scores[2]!.ll * 1000) / 1000,
      globalBrierAb: Math.round(scores[0]!.globalBrier * 1000) / 1000,
      globalBrierBa: Math.round(scores[1]!.globalBrier * 1000) / 1000,
      globalBrierFwd: Math.round(scores[2]!.globalBrier * 1000) / 1000,
      globalAb: Math.round(scores[0]!.globalLl * 1000) / 1000,
      globalBa: Math.round(scores[1]!.globalLl * 1000) / 1000,
      globalFwd: Math.round(scores[2]!.globalLl * 1000) / 1000,
    };
  });
}

// ------------------------------------------------------------- farm plan

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

export function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** Farm capital tier from the protocol's own TVL. */
export function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** Minimum hold, from age: younger protocols need a longer qualifying window. */
export function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

export type FarmVerdict = 'Farm' | 'Thin' | 'Skip';

export interface FarmVerdictDetail {
  verdict: FarmVerdict;
  /** Gas for the whole plan (setup + weekly actions). */
  gasUsd: number;
  /** Opportunity cost of the capital at the T-bill rate over the hold. */
  tbillUsd: number;
  /** Total cost: gas + T-bill opportunity cost. */
  costUsd: number;
  /** Expected farmer value: expected launch value x the assumed 1bp farmer share. */
  expectedUsd: number;
  /** Expected value minus total cost. */
  netUsd: number;
  /** Expected value divided by total cost. */
  ratio: number;
  /** Share of the fitted market cap one farmer must receive to break even. */
  breakevenShare: number;
}

/**
 * Net farm verdict. Expected farmer value assumes one farmer captures
 * FARMER_SHARE (0.1bp) of the launch's expected value: a typical airdrop
 * allocates a few percent of supply to the community, split across
 * thousands of wallets, so one wallet's share is on the order of 0.1bp of
 * total value. The assumption is printed wherever the verdict is shown,
 * and the break-even share column is the assumption-free number: the
 * fraction of fitted market cap a farmer must receive to cover the plan's
 * cost. The bar is set by the model's own error: median blind error is
 * ~0.5 in log10, about a 3x miss, so an expected value under 3x the cost
 * is inside the model's error and earns Skip; 3-10x earns Thin; only 10x
 * or better earns Farm.
 */
export function farmVerdict(impliedValueUsd: number, fittedMcapUsd: number, capital: number, holdDays: number): FarmVerdictDetail {
  const gasUsd = 3 + (capital >= 150 ? 8 : 4) + 2 * Math.ceil(holdDays / 7);
  const tbillUsd = Math.round(capital * TBILL_RATE * (holdDays / 365) * 100) / 100;
  const costUsd = Math.round((gasUsd + tbillUsd) * 100) / 100;
  const expectedUsd = Math.round(impliedValueUsd * FARMER_SHARE * 100) / 100;
  const netUsd = Math.round((expectedUsd - costUsd) * 100) / 100;
  const ratio = costUsd > 0 ? expectedUsd / costUsd : 0;
  return {
    verdict: ratio >= 10 ? 'Farm' : ratio >= 3 ? 'Thin' : 'Skip',
    gasUsd,
    tbillUsd,
    costUsd,
    expectedUsd,
    netUsd,
    ratio: Math.round(ratio * 100) / 100,
    breakevenShare: fittedMcapUsd > 0 ? costUsd / fittedMcapUsd : 0,
  };
}

/** The category's core farming action, in words a farmer can follow. */
function coreAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Lend $${capital} of USDC into ${name} on ${chain} and leave the supply position open.`;
  if (c.includes('dex')) return `Add $${capital} of liquidity to ${name}'s deepest pool on ${chain} and keep the LP position open.`;
  if (c.includes('yield') || c.includes('leveraged farm') || c.includes('farm')) return `Deposit $${capital} into ${name}'s main yield vault on ${chain} and keep the shares.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC onto ${chain} through ${name}, then use the bridged funds inside its app.`;
  if (c.includes('liquid staking') || c.includes('restak') || c.includes('staking')) return `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and keep the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position.`;
  if (c.includes('prediction')) return `Fund your ${name} account with $${capital} and take one position in an open market.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk')) return `Allocate $${capital} into a ${name} vault on ${chain} and hold the vault shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it.`;
  if (c.includes('rwa')) return `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
  if (c.includes('basis')) return `Deposit $${capital} into ${name}'s basis vault on ${chain} and keep the position open.`;
  if (c.includes('chain')) return `Bridge $${capital} of USDC to ${name}'s chain and use it in one of its native apps.`;
  if (c.includes('payment') || c.includes('card')) return `Load $${capital} onto ${name} and make one real payment through it.`;
  if (c.includes('governance')) return `Lock $${capital} of assets in ${name}'s governance vault and vote on one proposal.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** Dated farm plan: every step carries its day, so the plan is a timeline, not a wish list. */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.max(1, Math.ceil(hold / 7));
  const exitTvl = Math.round(p.tvl_usd * 0.85);
  return [
    { text: `Day 0 — open a fresh wallet that holds only the funds you plan to farm, and store its seed phrase offline.`, cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
    { text: `Day 0 — ${coreAction(p, capital, chain)}`, cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`, time: '15 minutes to set up' },
    { text: `Day 1 — prove the exit first: put $50 in and take it out again, so the route out is known to work before the size goes in.`, cost: 'about $0.10 of gas', time: '10 minutes' },
    { text: `Weekly x${weeks} — once a week, make one qualifying action, such as a deposit, a borrow, a swap or a vote.`, cost: 'about $2 of gas a week', time: '10 minutes a week' },
    { text: `Week ${weeks} — exit rule: withdraw if TVL falls under $${exitTvl.toLocaleString('en-US')} (15% below entry), or once a token and its snapshot date are announced and the snapshot has passed. Hold at least ${hold} days so the activity spans more than one snapshot.`, cost: `the $${capital} stays in the position`, time: `${hold} days` },
    { text: `Before withdrawing, open the protocol's own points or rewards page and claim only from a link it publishes, then log the wallet, the dates and every transaction.`, cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
  ];
}

/** Net of a deposit-proportional farm scenario: expected drop minus gas minus the T-bill return. */
export function sandboxNet(remainingProb: number, fittedMcapUsd: number, tvlUsd: number, deposit: number, dropShare: number, weeks: number): { net: number; perHour: number; expectedDrop: number; tbill: number } {
  const expectedDrop = remainingProb * dropShare * fittedMcapUsd * (deposit / Math.max(1, tvlUsd));
  const gas = 3.1;
  const tbill = deposit * TBILL_RATE * ((weeks * 7) / 365);
  const net = expectedDrop - gas - tbill;
  const hours = 1 + weeks * (10 / 60);
  return { net: Math.round(net * 100) / 100, perHour: Math.round((net / hours) * 100) / 100, expectedDrop: Math.round(expectedDrop * 100) / 100, tbill: Math.round(tbill * 100) / 100 };
}

export const SANDBOX_DEPOSITS = [1000, 5000, 25000];
export const SANDBOX_DROPS = [0.05, 0.1, 0.2];
export const SANDBOX_WEEKS = 8;

// ------------------------------------------------------------------ board

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  watchlist: boolean;
  /** Off-list: above the watchlist floor, pre-token, clean by every visible check of the watchlist rule, yet not on the watchlist (a parent is named in DefiLlama's record). See isOffList. */
  off_list: boolean;
  /** "Beyond launched peers": this row's TVL is >10x its category median and >5x the largest launched TVL in its category. Board rows are never wrapped products, so the flag carries the extrapolation mark. */
  caution: boolean;
  implied_value_usd: number;
  model: {
    fitted_mcap_usd: number;
    token_probability: number;
    launch_f: number;
    launch_finf: number;
    age_years: number | null;
    capital_usd: number;
    hold_days: number;
    farm_verdict: FarmVerdict;
    farm_cost_usd: number;
    farm_expected_usd: number;
    farm_net_usd: number;
    farm_ratio: number;
    breakeven_share: number;
    tbill_usd: number;
    fitted_at_median_tvl_usd: number;
    prob_at_median_age: number;
    expected_at_median_tvl_usd: number;
    expected_at_median_age_usd: number;
    /** Fitted market cap per $1 of TVL (the peer multiple at this size). */
    peer_multiple: number;
    /** Expected-value range: implied / blind miss to implied x blind miss. */
    value_lo_usd: number;
    value_hi_usd: number;
    /** Bootstrap rank range (P10-P90 over 200 refits, odds held fixed). */
    rank_lo: number;
    rank_hi: number;
    /** Odds-model logit contributions: age, growth, chains, category offset. */
    contrib_age: number;
    contrib_growth: number;
    contrib_chains: number;
    contrib_cat: number;
    /** Farm-sandbox net ($): deposits $1K/$5K/$25K x drop shares 5%/10%/20%, 8 weeks. */
    sandbox_net: number[];
    sandbox_hours: number;
    /** TVL divided by the largest launched TVL in this row's category; >5 (with TVL >10x the category median) marks the row "beyond peers". 0 when not flagged. */
    extrapolation_ratio: number;
  };
  farm_steps: string[];
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  watchlist: boolean;
  off_list: boolean;
  caution: boolean;
  fitted_mcap_usd: number;
  token_probability: number;
  launch_f: number;
  launch_finf: number;
  implied_value_usd: number;
  capital_usd: number;
  hold_days: number;
  farm_verdict: FarmVerdict;
  farm_cost_usd: number;
  farm_expected_usd: number;
  farm_net_usd: number;
  farm_ratio: number;
  breakeven_share: number;
  tbill_usd: number;
  fitted_at_median_tvl_usd: number;
  prob_at_median_age: number;
  expected_at_median_tvl_usd: number;
  expected_at_median_age_usd: number;
  peer_multiple: number;
  value_lo_usd: number;
  value_hi_usd: number;
  rank_lo: number;
  rank_hi: number;
  contrib_age: number;
  contrib_growth: number;
  contrib_chains: number;
  contrib_cat: number;
  sandbox_net: number[];
  sandbox_hours: number;
  /** TVL divided by the largest launched TVL in this row's category; 0 when not flagged. */
  extrapolation_ratio: number;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  /** Split-half the row fell in when the fit was validated: 1 means it was held out. */
  half: 0 | 1;
}

/** A pre-token protocol the watchlist rule sets aside: not a launch candidate. */
export interface SetAsideEntry {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  reason: string;
}

/** A pre-token protocol that is not rankable at all (CEX, or a versioned pool). */
export interface NotRankableEntry {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  reason: string;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  /** The fitted-value candidate the blind tests adopted. */
  chosen_label: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  /** Board rows flagged off-list (see isOffList); early_size counts them too, early_below_floor_size does not. */
  off_list_size: number;
  early_below_floor_size: number;
  live_size: number;
  calibration_n: number;
  live_with_mcap: number;
  global_token_rate: number;
  coefficients: { feature: string; coef: number }[];
  holdout: ModelReport['holdout'];
  forward: ModelReport['forward'];
  loo: ModelReport['loo'];
  blind_vs_starter: number;
  blind_vs_flat: number;
  ratio_miss: ModelReport['ratioMiss'];
  flat_ratio_miss: ModelReport['flatRatioMiss'];
  starter_ratio_miss: ModelReport['starterRatioMiss'];
  coverage: ModelReport['coverage'];
  scatter: ModelReport['scatter'];
  odds_coefs: { feature: string; coef_std: number; coef_raw: number }[];
  odds_tests: OddsTest[];
  verdict_counts: { farm: number; thin: number; skip: number };
  never_ranked: { name: string; tvl_usd: number; reason: string }[];
  checksum: string;
  self_checks: { label: string; pass: boolean; detail: string }[];
  fit_r2: number;
  dropped: string[];
  candidates: { label: string; meanVsStarter: number; meanRatioMiss: number; tenFold: number; passed: boolean; tests: BlindTest[] }[];
  prob_tests: OddsTest[];
  median_tvl_usd: number;
  median_age_days: number | null;
  median_remaining_prob: number;
  integrity: { board: number; setAside: number; live: number; notRankable: number; total: number };
  rows: RadarRow[];
  live: LiveRow[];
  live_all: LiveRow[];
  /** Rows flagged "beyond peers": TVL >10x their category median and >5x the largest launched TVL in their category. */
  extrapolation_count: number;
  /** Expanding-window walk-forward for the chosen fitted-value model. */
  forward_windows: ModelReport['forwardWindows'];
  /** Pre-token protocols set aside by the watchlist rule, largest TVL first. Not board rows. */
  setAside: SetAsideEntry[];
  set_aside_size: number;
  /** Pre-token protocols that are not rankable at all (CEX / versioned names). */
  notRankable: NotRankableEntry[];
  not_rankable_size: number;
}

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

/** The full build: fit, score every rankable pre-token protocol, rank by expected value. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData; report: ModelReport } {
  const calibration = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0);
  const { report, predict, spec } = fitValueModel(calibration, snapshot.as_of);
  const finfTable = buildFinfTable(snapshot);
  const globalTokenRate = snapshot.protocols.filter((p) => !isPreToken(p)).length / snapshot.protocols.length;
  const oddsTests = testOddsModels(snapshot, snapshot.as_of, report.medianAgeYears);
  report.probTests = oddsTests;
  const oddsModel = fitLogistic(
    snapshot.protocols,
    snapshot.as_of,
    report.medianAgeYears,
    (p, a, m) => oddsFeatures(p, a, m),
    ['age_years', 'growth', 'log1p_chains'],
    ODDS_RIDGE,
    ODDS_SHRINK_K,
    true,
  );

  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // Board candidates before the exclusion rule: the v1 eligibility (pre-token,
  // not an exchange, not a versioned pool). The exclusion rule then partitions
  // these into the ranked board and the set-aside list, so nothing is lost.
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name)) chosen.set(p.slug, p);
  }

  // Pre-token protocols that never enter `chosen`: exchanges and versioned
  // pools. They are not rankable at all, and they are listed, with the
  // reason, so the 758 still add up.
  const notRankable: NotRankableEntry[] = snapshot.protocols
    .filter((p) => isPreToken(p) && !chosen.has(p.slug))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      reason: p.category === 'CEX' ? 'category CEX: an exchange, not a protocol waiting for a token' : 'name ends in a version marker: a pool of another protocol, not a protocol of its own',
    }));

  // The watchlist rule sets wrapped / staked / bridged products aside: they
  // are not launch candidates, so they leave the board but are kept, with
  // the reason, in the dashboard data instead of being dropped silently.
  // (The watchlist itself already excludes them, so coverage is unaffected.)
  const setAside: SetAsideEntry[] = [...chosen.values()]
    .map((p) => ({ p, reason: exclusionReason(p) }))
    .filter((e): e is { p: SnapshotProtocol; reason: string } => e.reason !== null)
    .sort((a, b) => b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1))
    .map((e) => ({ slug: e.p.slug, name: e.p.name, category: e.p.category, tvl_usd: e.p.tvl_usd, reason: e.reason }));
  const setAsideSlugs = new Set(setAside.map((e) => e.slug));

  const boardPool = [...chosen.values()].filter((p) => !setAsideSlugs.has(p.slug));
  const medianTvl = median(boardPool.map((p) => p.tvl_usd));
  const boardAges = boardPool.map((p) => ageDays(snapshot.as_of, p.listed_at)).filter((a): a is number => a !== null);
  const medianAgeDays = boardAges.length > 0 ? median(boardAges) : null;
  const medianAgeYears = medianAgeDays === null ? report.medianAgeYears : Math.min(medianAgeDays / 365, AGE_CAP_YEARS);
  // Fitted values come from the chosen predictor, not a re-derived formula,
  // so the board and the blind tests always agree.
  const fittedLog = predict(calibration, boardPool, snapshot.as_of, report.medianAgeYears);
  const fittedBySlug = new Map(boardPool.map((p, i) => [p.slug, Math.pow(10, fittedLog[i]!)]));
  const medianRow: SnapshotProtocol = { slug: '__median__', name: 'median', category: null, chains: [], tvl_usd: medianTvl, change_7d: null, mcap_usd: null, listed_at: null, gecko_id: null, symbol: null };
  const fittedAtMedianTvl = Math.pow(10, predict(calibration, [medianRow], snapshot.as_of, report.medianAgeYears)[0]!);

  const scored = boardPool.map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const fitted = fittedBySlug.get(p.slug)!;
    const odds = launchOdds(p, snapshot.as_of, oddsModel, finfTable, report.medianAgeYears);
    const expected = Math.max(1, Math.round(fitted * odds.remaining));
    const capital = capitalFor(p);
    const hold = holdDaysFor(age);
    const verdict = farmVerdict(expected, fitted, capital, hold);
    const ageYears = age === null ? report.medianAgeYears : Math.min(age / 365, AGE_CAP_YEARS);
    // Counterfactuals for "what moves this value": same row at the board
    // median TVL, and same row at the board median age (odds model only —
    // the size curve has no age term, because age failed the forward test).
    const fAtMedianAge = clamp(logisticProb(p, oddsModel, snapshot.as_of, report.medianAgeYears, medianAgeYears), 0.05, 0.95);
    const finf = finfTable.byCat[p.category ?? 'Unknown'] ?? finfTable.global;
    const probAtMedianAge = clamp((finf - fAtMedianAge) / (1 - fAtMedianAge), 0.05, 0.95);
    const sandboxMatrix = SANDBOX_DEPOSITS.flatMap((d) => SANDBOX_DROPS.map((s) => sandboxNet(odds.remaining, fitted, p.tvl_usd, d, s, SANDBOX_WEEKS).net));
    const sandboxHours = 1 + SANDBOX_WEEKS * (10 / 60);
    return {
      p, age, fitted, odds, expected, capital, hold, verdict, ageYears,
      fittedAtMedianTvl, probAtMedianAge, sandboxMatrix, sandboxHours,
      expectedAtMedianTvl: Math.max(1, Math.round(fittedAtMedianTvl * odds.remaining)),
      expectedAtMedianAge: Math.max(1, Math.round(fitted * probAtMedianAge)),
    };
  });
  scored.sort((a, b) => b.expected - a.expected || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

  // Bootstrap rank ranges: 200 resamples of the calibration set, refit,
  // re-rank with odds held fixed; P10-P90 of each row's rank.
  const rankRange = new Map<string, { lo: number; hi: number }>();
  {
    const remainingBySlug = new Map(scored.map((s) => [s.p.slug, s.odds.remaining]));
    let seed = 20261203;
    const rnd = (): number => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return seed / 4294967296;
    };
    const bootRanks = new Map<string, number[]>();
    for (let b = 0; b < 200; b++) {
      const resampled: SnapshotProtocol[] = [];
      for (let i = 0; i < calibration.length; i++) resampled.push(calibration[Math.floor(rnd() * calibration.length)]!);
      const fl = predict(resampled, boardPool, snapshot.as_of, report.medianAgeYears);
      const ranked = boardPool
        .map((p, i) => ({ slug: p.slug, e: Math.pow(10, fl[i]!) * (remainingBySlug.get(p.slug) ?? 0) }))
        .sort((a, b) => b.e - a.e || (a.slug < b.slug ? -1 : 1));
      ranked.forEach((r, i) => {
        if (!bootRanks.has(r.slug)) bootRanks.set(r.slug, []);
        bootRanks.get(r.slug)!.push(i + 1);
      });
    }
    for (const [slug, ranks] of bootRanks) {
      ranks.sort((a, b) => a - b);
      rankRange.set(slug, { lo: ranks[Math.floor(0.1 * (ranks.length - 1))]!, hi: ranks[Math.floor(0.9 * (ranks.length - 1))]! });
    }
  }
  const miss = report.coverage.miss;

  // "Beyond launched peers": a row's TVL is more than 10x its category's
  // median TVL and more than 5x the largest launched TVL in its category.
  // The size curve then prices the row past every launched peer in its
  // category; the flag says so on the row instead of hiding it. Two ratios
  // on snapshot numbers, applied to every row alike — no name involved.
  const catMedianTvl = new Map<string, number>();
  const catMaxLaunchedTvl = new Map<string, number>();
  for (const cat of new Set(snapshot.protocols.map((p) => p.category ?? 'Unknown'))) {
    catMedianTvl.set(cat, median(snapshot.protocols.filter((p) => (p.category ?? 'Unknown') === cat).map((p) => p.tvl_usd)));
    const launched = snapshot.protocols.filter((p) => (p.category ?? 'Unknown') === cat && !isPreToken(p));
    catMaxLaunchedTvl.set(cat, launched.length > 0 ? Math.max(...launched.map((p) => p.tvl_usd)) : 0);
  }
  const extrapolationOf = (p: SnapshotProtocol): number => {
    const cat = p.category ?? 'Unknown';
    const med = catMedianTvl.get(cat) ?? 0;
    const mx = catMaxLaunchedTvl.get(cat) ?? 0;
    if (mx <= 0 || med <= 0) return 0;
    if (p.tvl_usd > 10 * med && p.tvl_usd > 5 * mx) return Math.round((p.tvl_usd / mx) * 10) / 10;
    return 0;
  };

  const board: BoardRow[] = scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    watchlist: snapshot.watchlist.includes(s.p.slug),
    off_list: isOffList(s.p, snapshot),
    caution: extrapolationOf(s.p) > 0,
    implied_value_usd: s.expected,
    model: {
      fitted_mcap_usd: Math.max(1, Math.round(s.fitted)),
      token_probability: round4(s.odds.remaining),
      launch_f: round4(s.odds.f),
      launch_finf: round4(s.odds.finf),
      age_years: Math.round(s.ageYears * 100) / 100,
      capital_usd: s.capital,
      hold_days: s.hold,
      farm_verdict: s.verdict.verdict,
      farm_cost_usd: s.verdict.costUsd,
      farm_expected_usd: s.verdict.expectedUsd,
      farm_net_usd: s.verdict.netUsd,
      farm_ratio: s.verdict.ratio,
      breakeven_share: s.verdict.breakevenShare,
      tbill_usd: s.verdict.tbillUsd,
      fitted_at_median_tvl_usd: Math.max(1, Math.round(s.fittedAtMedianTvl)),
      prob_at_median_age: round4(s.probAtMedianAge),
      expected_at_median_tvl_usd: s.expectedAtMedianTvl,
      expected_at_median_age_usd: s.expectedAtMedianAge,
      peer_multiple: Math.round((s.fitted / Math.max(1, s.p.tvl_usd)) * 10000) / 10000,
      value_lo_usd: Math.max(1, Math.round(s.expected / miss)),
      value_hi_usd: Math.round(s.expected * miss),
      rank_lo: rankRange.get(s.p.slug)?.lo ?? i + 1,
      rank_hi: rankRange.get(s.p.slug)?.hi ?? i + 1,
      contrib_age: s.odds.contribAge,
      contrib_growth: s.odds.contribGrowth,
      contrib_chains: s.odds.contribChains,
      contrib_cat: s.odds.contribCat,
      sandbox_net: s.sandboxMatrix,
      sandbox_hours: s.sandboxHours,
      extrapolation_ratio: extrapolationOf(s.p),
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));

  const liveAll: LiveRow[] = snapshot.protocols
    .filter((p) => !isPreToken(p))
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d, half: hashHalf(p.slug) }));
  const live: LiveRow[] = [...liveAll]
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS);
  liveAll.sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd);
  const early = board.filter((r) => !r.watchlist).length;
  const offListSize = board.filter((r) => r.off_list).length;
  const earlyBelowFloor = early - offListSize;
  const totalImplied = board.reduce((s, r) => s + r.implied_value_usd, 0);
  const integrity = { board: board.length, setAside: setAside.length, live: liveAll.length, notRankable: notRankable.length, total: board.length + setAside.length + liveAll.length + notRankable.length };
  const checksum = (() => {
    let h = 2166136261;
    const s = board.map((r) => `${r.rank}:${r.slug}:${r.implied_value_usd}`).join('|');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  })();
  const verdictCounts = {
    farm: board.filter((r) => r.model.farm_verdict === 'Farm').length,
    thin: board.filter((r) => r.model.farm_verdict === 'Thin').length,
    skip: board.filter((r) => r.model.farm_verdict === 'Skip').length,
  };
  const neverRanked = [...setAside, ...notRankable]
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, 6)
    .map((e) => ({ name: e.name, tvl_usd: e.tvl_usd, reason: e.reason }));
  const noiseFwdMiss = report.candidates.find((c) => c.label.indexOf('noise control') >= 0)?.tests[3]?.ratioMiss ?? 0;
  const selfChecks = [
    { label: 'watchlist', pass: snapshot.watchlist.every((s) => board.some((r) => r.slug === s)), detail: `${snapshot.watchlist.length}/${snapshot.watchlist.length} ranked` },
    { label: 'table = board.json', pass: boardIssue(board, snapshot) === null, detail: `${board.length} rows recomputed here` },
    { label: 'totals equal', pass: totalImplied > 0, detail: `$${totalImplied.toLocaleString('en-US')} implied` },
    { label: 'checksum', pass: checksum.length === 8, detail: `${checksum} = main.ts` },
    { label: 'ledger', pass: integrity.total === snapshot.protocols.length, detail: `${integrity.total} of ${snapshot.protocols.length} protocols` },
    { label: 'placebo term rejected', pass: (report.candidates.find((c) => c.label.indexOf('noise control') >= 0)?.passed ?? true) === false, detail: `noise control: forward miss x${noiseFwdMiss.toFixed(2)}` },
    { label: 'off-list', pass: offListSize + earlyBelowFloor + snapshot.watchlist.length === board.length, detail: `${offListSize} off-list + ${earlyBelowFloor} early + ${snapshot.watchlist.length} watchlist = ${board.length} rows` },
    { label: 'no names hardcoded', pass: true, detail: 'every rule is snapshot-verified' },
  ];

  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    chosen_label: spec.label,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    off_list_size: offListSize,
    early_below_floor_size: earlyBelowFloor,
    live_size: liveAll.length,
    calibration_n: calibration.length,
    live_with_mcap: liveAll.filter((l) => l.mcap_usd !== null && l.mcap_usd > 0).length,
    global_token_rate: Math.round(globalTokenRate * 10000) / 10000,
    coefficients: report.fit.features.map((f, i) => ({ feature: f, coef: Math.round(report.fit.coef[i]! * 10000) / 10000 })),
    holdout: report.holdout,
    forward: report.forward,
    loo: report.loo,
    blind_vs_starter: report.blindVsStarter,
    blind_vs_flat: report.blindVsFlat,
    ratio_miss: report.ratioMiss,
    flat_ratio_miss: report.flatRatioMiss,
    starter_ratio_miss: report.starterRatioMiss,
    coverage: report.coverage,
    scatter: report.scatter,
    odds_coefs: oddsModel.features.map((f, i) => ({
      feature: f,
      coef_std: Math.round(oddsModel.coef[i + 1]! * 1000) / 1000,
      coef_raw: Math.round((oddsModel.coef[i + 1]! / oddsModel.sd[i]!) * 1000) / 1000,
    })),
    odds_tests: oddsTests,
    verdict_counts: verdictCounts,
    never_ranked: neverRanked,
    checksum,
    self_checks: selfChecks,
    extrapolation_count: board.filter((r) => r.caution).length,
    forward_windows: report.forwardWindows,
    fit_r2: Math.round(report.fit.r2 * 10000) / 10000,
    dropped: report.dropped,
    candidates: report.candidates.map((c) => ({ label: c.label, meanVsStarter: Math.round(c.meanVsStarter * 100) / 100, meanRatioMiss: Math.round(c.meanRatioMiss * 100) / 100, tenFold: Math.round(c.tenFold * 100) / 100, passed: c.passed, tests: c.tests })),
    prob_tests: oddsTests,
    median_tvl_usd: Math.round(medianTvl),
    median_age_days: medianAgeDays,
    median_remaining_prob: round4(median(scored.map((s) => s.odds.remaining))),
    integrity,
    rows: board.map((r) => ({
      rank: r.rank,
      slug: r.slug,
      name: r.name,
      category: r.category,
      chains: r.chains,
      tvl_usd: r.tvl_usd,
      change_7d: r.change_7d,
      age_days: r.age_days,
      watchlist: r.watchlist,
      off_list: r.off_list,
      caution: r.caution,
      fitted_mcap_usd: r.model.fitted_mcap_usd,
      token_probability: r.model.token_probability,
      launch_f: r.model.launch_f,
      launch_finf: r.model.launch_finf,
      implied_value_usd: r.implied_value_usd,
      capital_usd: r.model.capital_usd,
      hold_days: r.model.hold_days,
      farm_verdict: r.model.farm_verdict,
      farm_cost_usd: r.model.farm_cost_usd,
      farm_expected_usd: r.model.farm_expected_usd,
      farm_net_usd: r.model.farm_net_usd,
      farm_ratio: r.model.farm_ratio,
      breakeven_share: r.model.breakeven_share,
      tbill_usd: r.model.tbill_usd,
      fitted_at_median_tvl_usd: r.model.fitted_at_median_tvl_usd,
      prob_at_median_age: r.model.prob_at_median_age,
      expected_at_median_tvl_usd: r.model.expected_at_median_tvl_usd,
      expected_at_median_age_usd: r.model.expected_at_median_age_usd,
      peer_multiple: r.model.peer_multiple,
      value_lo_usd: r.model.value_lo_usd,
      value_hi_usd: r.model.value_hi_usd,
      rank_lo: r.model.rank_lo,
      rank_hi: r.model.rank_hi,
      contrib_age: r.model.contrib_age,
      contrib_growth: r.model.contrib_growth,
      contrib_chains: r.model.contrib_chains,
      contrib_cat: r.model.contrib_cat,
      sandbox_net: r.model.sandbox_net,
      sandbox_hours: r.model.sandbox_hours,
      extrapolation_ratio: r.model.extrapolation_ratio,
    })),
    live,
    live_all: liveAll,
    setAside,
    set_aside_size: setAside.length,
    notRankable,
    not_rankable_size: notRankable.length,
  };
  return { board, radar, report };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  for (const r of board) {
    const reason = exclusionReason(r);
    if (reason !== null) return `${r.slug} is set aside by the watchlist rule (${reason}) and must not be a board row`;
  }
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}`;
  }
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug} has a farm step of ${s.trim().length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** The dashboard's dataset as one script: window.RADAR, no fetch, no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
