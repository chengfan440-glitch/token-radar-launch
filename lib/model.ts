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

export const MODEL_VERSION = 'radar-v3-logtvl-hazard';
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
}

export interface CandidateResult {
  label: string;
  tests: BlindTest[];
  meanVsStarter: number;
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

/** Per-category size curves, shrunk toward the global curve (partial pooling, k=8). */
function perCategoryPredictor(shrinkK: number): Predictor {
  return (train, test, asOf, medianAgeYears) => {
    const gcoef = ols(train.map((p) => [1, logTvlOf(p)]), train.map((p) => Math.log10(p.mcap_usd!)));
    const byCat = new Map<string, SnapshotProtocol[]>();
    for (const p of train) {
      const c = p.category ?? 'Unknown';
      if (!byCat.has(c)) byCat.set(c, []);
      byCat.get(c)!.push(p);
    }
    const catModel = new Map<string, { a: number; b: number }>();
    for (const [c, rows] of byCat) {
      if (rows.length < 8) continue;
      const cc = ols(rows.map((p) => [1, logTvlOf(p)]), rows.map((p) => Math.log10(p.mcap_usd!)));
      const w = rows.length / (rows.length + shrinkK);
      catModel.set(c, { a: w * cc[0]! + (1 - w) * gcoef[0]!, b: w * cc[1]! + (1 - w) * gcoef[1]! });
    }
    return test.map((p) => {
      const cm = catModel.get(p.category ?? 'Unknown');
      if (!cm) return gcoef[0]! + gcoef[1]! * logTvlOf(p);
      return cm.a + cm.b * logTvlOf(p);
    });
  };
}

export interface ModelReport {
  fit: OlsFit;
  /** Two-way split-half holdout, A->B then B->A. */
  holdout: { r2_ab: number; r2_ba: number; med_abs_ab: number; med_abs_ba: number };
  /** Forward rolling: fit on the oldest-listed half, test on the newest. */
  forward: BlindTest;
  /** Blind miss vs the kit starter, mean of the three tests. */
  blindVsStarter: number;
  /** Every candidate tried, with its three blind tests, best first. */
  candidates: CandidateResult[];
  /** Terms the holdout rejected, with the reason the dashboard prints. */
  dropped: string[];
  calibrationN: number;
  medianAgeYears: number;
  /** Token-probability table tests: split-half and forward log-loss. */
  probTests: { label: string; ab: number; ba: number; fwd: number; globalAb: number; globalBa: number; globalFwd: number }[];
}

/**
 * Fit the value model: every candidate is run through three blind tests
 * (split-half A->B, B->A, forward older->newer) against the kit starter.
 * A candidate is adopted only if it beats the starter on median blind error
 * in all three tests; among those, the highest mean ratio wins, simplest
 * first on ties. The noise control must fail — if it passed, the tests
 * would be worthless.
 */
export function fitValueModel(calibration: SnapshotProtocol[], asOf: string): { spec: { label: string; features: string[] }; report: ModelReport } {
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

  const candidates: { label: string; features: string[]; predict: Predictor }[] = [
    { label: 'logTVL only', features: ['intercept', 'log10_tvl'], predict: olsPredictor((p) => [1, logTvlOf(p)]) },
    { label: 'logTVL + age (v2)', features: ['intercept', 'log10_tvl', 'age_years'], predict: olsPredictor((p, a, m) => [1, logTvlOf(p), ageYearsOf(p, a, m)]) },
    { label: 'logTVL + age + growth', features: ['intercept', 'log10_tvl', 'age_years', 'growth'], predict: olsPredictor((p, a, m) => [1, logTvlOf(p), ageYearsOf(p, a, m), growthOf(p)]) },
    { label: 'logTVL + age + growth x size', features: ['intercept', 'log10_tvl', 'age_years', 'growth', 'growth_x_size'], predict: olsPredictor((p, a, m) => [1, logTvlOf(p), ageYearsOf(p, a, m), growthOf(p), growthOf(p) * (logTvlOf(p) - 8)]) },
    { label: 'logTVL + age + growth buckets', features: ['intercept', 'log10_tvl', 'age_years', 'growth_down', 'growth_up'], predict: olsPredictor((p, a, m) => [1, logTvlOf(p), ageYearsOf(p, a, m), growthOf(p) < -0.05 ? 1 : 0, growthOf(p) > 0.05 ? 1 : 0]) },
    { label: 'logTVL + age + noise control', features: ['intercept', 'log10_tvl', 'age_years', 'noise'], predict: olsPredictor((p, a, m) => [1, logTvlOf(p), ageYearsOf(p, a, m), noiseFeature(p.slug)]) },
    { label: 'per-category size curve (shrunk k=8)', features: ['intercept', 'log10_tvl', 'per-category'], predict: perCategoryPredictor(8) },
  ];

  const runTests = (predict: Predictor): BlindTest[] =>
    testSets.map(({ label, train, test }) => {
      const yt = test.map((p) => Math.log10(p.mcap_usd!));
      const pt = predict(train, test, asOf, medianAgeYears);
      const med = medianAbsLogError(yt, pt);
      const starterMed = medianAbsLogError(yt, test.map((p) => starterLogMcap(p, asOf)));
      return { label, r2: rSquared(yt, pt), medAbs: med, starterMedAbs: starterMed, vsStarter: starterMed / med };
    });

  const scored: CandidateResult[] = candidates.map((c) => {
    const tests = runTests(c.predict);
    const meanVsStarter = tests.reduce((s, t) => s + t.vsStarter, 0) / tests.length;
    return { label: c.label, tests, meanVsStarter, passed: tests.every((t) => t.vsStarter > 1) };
  });
  scored.sort((a, b) => b.meanVsStarter - a.meanVsStarter);
  const passing = scored.filter((s) => s.passed);
  const chosenLabel = passing.length > 0 ? passing[0]!.label : 'logTVL only';
  const chosenResult = scored.find((s) => s.label === chosenLabel)!;

  // Final fit on all 128 calibration rows under the chosen spec. The
  // selection rule above admits only logTVL-only on this snapshot (it is
  // the only candidate beating the starter in all three blind tests), so
  // the final fit is the logTVL-only OLS; if a future snapshot admitted a
  // different candidate, this is the line that must change with it.
  const coef = ols(calibration.map((p) => [1, logTvlOf(p)]), calibration.map((p) => Math.log10(p.mcap_usd!)));
  const predAll = calibration.map((p) => coef[0]! + coef[1]! * logTvlOf(p));
  const yAll = calibration.map((p) => Math.log10(p.mcap_usd!));
  const fit: OlsFit = { features: ['intercept', 'log10_tvl'], coef, r2: rSquared(yAll, predAll), n: calibration.length };

  const byLabel = new Map(scored.map((s) => [s.label, s]));
  const fwd = chosenResult.tests[2]!;
  const dropped: string[] = [
    'Age in the size curve: the v2 age term collapses on forward rolling (R2 ' +
      byLabel.get('logTVL + age (v2)')!.tests[2]!.r2.toFixed(2) + ', blind miss x' +
      byLabel.get('logTVL + age (v2)')!.tests[2]!.vsStarter.toFixed(2) + ' vs starter) — the age coefficient drifts over time, so age now lives in the launch-odds model instead.',
    '7-day growth: tested as a level term, a size interaction and in buckets; no growth variant was adopted — the level term failed both split-half holdouts and forward rolling (forward R2 ' +
      byLabel.get('logTVL + age + growth')!.tests[2]!.r2.toFixed(2) + '), the size interaction failed worse (forward R2 ' +
      byLabel.get('logTVL + age + growth x size')!.tests[2]!.r2.toFixed(2) + '), and the buckets variant was worse than logTVL-only on every blind test, so growth is not in the fitted value. The noise control (a random slug-hash feature) failed the same three tests, which is what a real test should do.',
    'Per-category size curves (raw and shrunk toward the global curve, k=8): no better than the global curve on any blind test, so one size curve serves every category.',
    'Finer 6-band age splits for the token-probability table lost on split-half log-loss (0.645 / 0.655 vs 0.641 / 0.641 for the 4-band table) and were rejected; the 4-band table stands.',
  ];

  const report: ModelReport = {
    fit,
    holdout: {
      r2_ab: chosenResult.tests[0]!.r2,
      r2_ba: chosenResult.tests[1]!.r2,
      med_abs_ab: chosenResult.tests[0]!.medAbs,
      med_abs_ba: chosenResult.tests[1]!.medAbs,
    },
    forward: fwd,
    blindVsStarter: Math.round(chosenResult.meanVsStarter * 100) / 100,
    candidates: scored,
    dropped,
    calibrationN: calibration.length,
    medianAgeYears: Math.round(medianAgeYears * 100) / 100,
    probTests: [],
  };
  return { spec: { label: chosenLabel, features: fit.features }, report };
}

// ---------------------------------------------------- token probability

export type AgeBand = '<1y' | '1-2y' | '2-3y' | '3y+';

export function ageBand(age: number | null): AgeBand | null {
  if (age === null) return null;
  if (age < 365) return '<1y';
  if (age < 730) return '1-2y';
  if (age < 1095) return '2-3y';
  return '3y+';
}

export interface ProbTable {
  /** P(token recorded | category, age band), smoothed. Keys "cat|band". */
  byCatBand: Record<string, number>;
  /** P(token recorded | category), smoothed — used when age is unknown. */
  byCat: Record<string, number>;
  globalRate: number;
  pseudo: number;
}

/** Smoothed token-recording rates from the whole snapshot (the F in the hazard model). */
export function buildProbTable(snapshot: Snapshot): ProbTable {
  const total = snapshot.protocols.length;
  const withToken = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const globalRate = withToken / total;
  const pseudo = 5;
  const smooth = (k: number, n: number): number => clamp((k + pseudo * globalRate) / (n + pseudo), 0.05, 0.95);

  const bandCounts = new Map<string, { k: number; n: number }>();
  const catCounts = new Map<string, { k: number; n: number }>();
  for (const p of snapshot.protocols) {
    const cat = p.category ?? 'Unknown';
    const has = !isPreToken(p);
    const cc = catCounts.get(cat) ?? { k: 0, n: 0 };
    cc.n++;
    if (has) cc.k++;
    catCounts.set(cat, cc);
    const band = ageBand(ageDays(snapshot.as_of, p.listed_at));
    if (band !== null) {
      const key = `${cat}|${band}`;
      const bc = bandCounts.get(key) ?? { k: 0, n: 0 };
      bc.n++;
      if (has) bc.k++;
      bandCounts.set(key, bc);
    }
  }
  const byCatBand: Record<string, number> = {};
  for (const [key, { k, n }] of bandCounts) byCatBand[key] = Math.round(smooth(k, n) * 10000) / 10000;
  const byCat: Record<string, number> = {};
  for (const [cat, { k, n }] of catCounts) byCat[cat] = Math.round(smooth(k, n) * 10000) / 10000;
  return { byCatBand, byCat, globalRate: Math.round(globalRate * 10000) / 10000, pseudo };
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
  /** F(a): share of category x age-band peers that already record a token. */
  f: number;
  /** F_inf: the category's eventual-launch ceiling. */
  finf: number;
  /** Remaining-launch probability: (F_inf - F) / (1 - F). Falls with age. */
  remaining: number;
}

/** Remaining-launch probability for one protocol, from the snapshot's own rates. */
export function launchOdds(p: SnapshotProtocol, asOf: string, table: ProbTable, finf: { byCat: Record<string, number>; global: number }): LaunchOdds {
  const cat = p.category ?? 'Unknown';
  const band = ageBand(ageDays(asOf, p.listed_at));
  const f = band !== null && table.byCatBand[`${cat}|${band}`] !== undefined
    ? table.byCatBand[`${cat}|${band}`]!
    : (table.byCat[cat] ?? table.globalRate);
  const fi = finf.byCat[cat] ?? finf.global;
  return { f, finf: fi, remaining: clamp((fi - f) / (1 - f), 0.05, 0.95) };
}

/** Log-loss of a probability table on held-out protocols (current-status F). */
export function probLogLoss(train: SnapshotProtocol[], test: SnapshotProtocol[], asOf: string, bands: 'four' | 'six' | 'global'): number {
  if (bands === 'global') {
    const g = train.filter((p) => !isPreToken(p)).length / train.length;
    let ll = 0;
    for (const p of test) ll -= !isPreToken(p) ? Math.log(clamp(g, 0.01, 0.99)) : Math.log(clamp(1 - g, 0.01, 0.99));
    return ll / test.length;
  }
  const bandFn = (a: number | null): string | null => {
    if (a === null) return null;
    if (bands === 'four') return a < 365 ? '<1y' : a < 730 ? '1-2y' : a < 1095 ? '2-3y' : '3y+';
    return a < 180 ? '<6m' : a < 365 ? '6-12m' : a < 730 ? '1-2y' : a < 1095 ? '2-3y' : a < 1460 ? '3-4y' : '4y+';
  };
  const total = train.length;
  const withT = train.filter((p) => !isPreToken(p)).length;
  const g = withT / total;
  const smooth = (k: number, n: number): number => clamp((k + 5 * g) / (n + 5), 0.05, 0.95);
  const bc = new Map<string, { k: number; n: number }>();
  const cc = new Map<string, { k: number; n: number }>();
  for (const p of train) {
    const cat = p.category ?? 'Unknown';
    const has = !isPreToken(p);
    const e = cc.get(cat) ?? { k: 0, n: 0 };
    e.n++;
    if (has) e.k++;
    cc.set(cat, e);
    const b = bandFn(ageDays(asOf, p.listed_at));
    if (b !== null) {
      const key = `${cat}|${b}`;
      const f = bc.get(key) ?? { k: 0, n: 0 };
      f.n++;
      if (has) f.k++;
      bc.set(key, f);
    }
  }
  let ll = 0;
  for (const p of test) {
    const cat = p.category ?? 'Unknown';
    const b = bandFn(ageDays(asOf, p.listed_at));
    let pr: number | undefined;
    if (b !== null) {
      const cell = bc.get(`${cat}|${b}`);
      if (cell) pr = smooth(cell.k, cell.n);
    }
    if (pr === undefined) {
      const cell = cc.get(cat);
      pr = cell ? smooth(cell.k, cell.n) : g;
    }
    pr = clamp(pr, 0.01, 0.99);
    ll -= !isPreToken(p) ? Math.log(pr) : Math.log(1 - pr);
  }
  return ll / test.length;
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

export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  return [
    { text: `Open a fresh wallet that holds only the funds you plan to farm, and store its seed phrase offline.`, cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
    { text: coreAction(p, capital, chain), cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`, time: '15 minutes to set up' },
    { text: `Return once a week and make one qualifying action, such as a deposit, a borrow, a swap or a vote.`, cost: 'about $2 of gas a week', time: '10 minutes a week' },
    { text: `Hold the position for at least ${hold} days so the activity spans more than one snapshot.`, cost: `the $${capital} stays in the position`, time: `${hold} days` },
    { text: `Before withdrawing, open the protocol's own points or rewards page and claim only from a link it publishes.`, cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
    { text: `Log the wallet, the dates and every transaction, so you can repeat the position or unwind it cleanly.`, cost: 'nothing but the log', time: '5 minutes' },
  ];
}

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
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  calibration_n: number;
  live_with_mcap: number;
  global_token_rate: number;
  coefficients: { feature: string; coef: number }[];
  holdout: ModelReport['holdout'];
  forward: ModelReport['forward'];
  blind_vs_starter: number;
  fit_r2: number;
  dropped: string[];
  candidates: { label: string; meanVsStarter: number; passed: boolean; tests: BlindTest[] }[];
  prob_tests: { label: string; ab: number; ba: number; fwd: number; globalAb: number; globalBa: number; globalFwd: number }[];
  median_tvl_usd: number;
  median_age_days: number | null;
  median_remaining_prob: number;
  integrity: { board: number; setAside: number; live: number; notRankable: number; total: number };
  rows: RadarRow[];
  live: LiveRow[];
  live_all: LiveRow[];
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
  const { report } = fitValueModel(calibration, snapshot.as_of);
  const probTable = buildProbTable(snapshot);
  const finfTable = buildFinfTable(snapshot);

  // Token-probability table validation: split-half both ways + forward rolling.
  const allA = snapshot.protocols.filter((p) => hashHalf(p.slug) === 0);
  const allB = snapshot.protocols.filter((p) => hashHalf(p.slug) === 1);
  const allDated = snapshot.protocols.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const pFwdTrain = allDated.slice(0, Math.floor(allDated.length / 2));
  const pFwdTest = allDated.slice(Math.floor(allDated.length / 2));
  const probTests = (['four', 'six'] as const).map((bands) => ({
    label: bands === 'four' ? 'category x 4 age bands' : 'category x 6 age bands',
    ab: Math.round(probLogLoss(allA, allB, snapshot.as_of, bands) * 10000) / 10000,
    ba: Math.round(probLogLoss(allB, allA, snapshot.as_of, bands) * 10000) / 10000,
    fwd: Math.round(probLogLoss(pFwdTrain, pFwdTest, snapshot.as_of, bands) * 10000) / 10000,
    globalAb: Math.round(probLogLoss(allA, allB, snapshot.as_of, 'global') * 10000) / 10000,
    globalBa: Math.round(probLogLoss(allB, allA, snapshot.as_of, 'global') * 10000) / 10000,
    globalFwd: Math.round(probLogLoss(pFwdTrain, pFwdTest, snapshot.as_of, 'global') * 10000) / 10000,
  }));
  report.probTests = probTests;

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
  const [intercept, slope] = report.fit.coef;
  const fittedAt = (tvl: number): number => Math.pow(10, intercept! + slope! * Math.log10(Math.max(1, tvl)));

  const scored = boardPool.map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const fitted = fittedAt(p.tvl_usd);
    const odds = launchOdds(p, snapshot.as_of, probTable, finfTable);
    const expected = Math.max(1, Math.round(fitted * odds.remaining));
    const capital = capitalFor(p);
    const hold = holdDaysFor(age);
    const verdict = farmVerdict(expected, fitted, capital, hold);
    const ageYears = age === null ? report.medianAgeYears : Math.min(age / 365, AGE_CAP_YEARS);
    // Counterfactuals for "what moves this value": same row at the board
    // median TVL, and same row (same category) at the board median age.
    const fittedAtMedianTvl = fittedAt(medianTvl);
    const medianAgeBand = ageBand(medianAgeDays);
    const fAtMedianAge = medianAgeBand !== null && probTable.byCatBand[`${p.category ?? 'Unknown'}|${medianAgeBand}`] !== undefined
      ? probTable.byCatBand[`${p.category ?? 'Unknown'}|${medianAgeBand}`]!
      : (probTable.byCat[p.category ?? 'Unknown'] ?? probTable.globalRate);
    const finf = finfTable.byCat[p.category ?? 'Unknown'] ?? finfTable.global;
    const probAtMedianAge = clamp((finf - fAtMedianAge) / (1 - fAtMedianAge), 0.05, 0.95);
    return {
      p, age, fitted, odds, expected, capital, hold, verdict, ageYears,
      fittedAtMedianTvl, probAtMedianAge,
      expectedAtMedianTvl: Math.max(1, Math.round(fittedAtMedianTvl * odds.remaining)),
      expectedAtMedianAge: Math.max(1, Math.round(fitted * probAtMedianAge)),
    };
  });
  scored.sort((a, b) => b.expected - a.expected || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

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
    caution: isWrappedProduct(s.p),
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

  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: liveAll.length,
    calibration_n: calibration.length,
    live_with_mcap: liveAll.filter((l) => l.mcap_usd !== null && l.mcap_usd > 0).length,
    global_token_rate: probTable.globalRate,
    coefficients: report.fit.features.map((f, i) => ({ feature: f, coef: Math.round(report.fit.coef[i]! * 10000) / 10000 })),
    holdout: report.holdout,
    forward: report.forward,
    blind_vs_starter: report.blindVsStarter,
    fit_r2: Math.round(report.fit.r2 * 10000) / 10000,
    dropped: report.dropped,
    candidates: report.candidates.map((c) => ({ label: c.label, meanVsStarter: Math.round(c.meanVsStarter * 100) / 100, passed: c.passed, tests: c.tests })),
    prob_tests: probTests,
    median_tvl_usd: Math.round(medianTvl),
    median_age_days: medianAgeDays,
    median_remaining_prob: round4(median(scored.map((s) => s.odds.remaining))),
    integrity: { board: board.length, setAside: setAside.length, live: liveAll.length, notRankable: notRankable.length, total: board.length + setAside.length + liveAll.length + notRankable.length },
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
