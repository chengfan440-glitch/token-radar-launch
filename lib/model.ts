// Token Radar v1 — value model.
//
// Idea: a token launch is worth what the market already pays for comparable
// launched tokens, times the chance this protocol ever records one.
//   1. Fit log10(market cap) on the launched protocols that carry a market
//      cap, with ordinary least squares solved from the normal equations.
//      Candidate terms are tested by split-half holdout (slug hash decides
//      the half); a term that does not help out-of-sample is dropped.
//   2. Token probability comes from the snapshot itself: within each
//      category x age band, the share of protocols that already record a
//      token, smoothed toward the global rate with 5 pseudo-counts.
//   3. Expected value = fitted market cap x token probability. The board
//      ranks every rankable pre-token protocol by that expectation.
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

export const MODEL_VERSION = 'radar-v1-ols';
export const LIVE_ROWS = 24;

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

export interface DesignSpec {
  /** Categories (besides the baseline) that get their own dummy. */
  dummyCats: string[];
  /** Median known age in years, used when listed_at is missing. */
  medianAgeYears: number;
  /** Which optional terms the holdout kept. */
  useGrowth: boolean;
  useAge: boolean;
  useCats: boolean;
}

/** Feature names for a spec, in column order (intercept first). */
function featureNames(spec: DesignSpec): string[] {
  const names = ['intercept', 'log10_tvl'];
  if (spec.useGrowth) names.push('growth');
  if (spec.useAge) names.push('age_years');
  if (spec.useCats) for (const c of spec.dummyCats) names.push(`cat:${c}`);
  return names;
}

/** One protocol's feature row under a spec. */
function featureRow(p: SnapshotProtocol, asOf: string, spec: DesignSpec): number[] {
  const row = [1, Math.log10(Math.max(1, p.tvl_usd))];
  if (spec.useGrowth) {
    const g = p.change_7d === null ? 0 : clamp(p.change_7d, GROWTH_FLOOR, GROWTH_CAP);
    row.push(g / 100);
  }
  if (spec.useAge) {
    const age = ageDays(asOf, p.listed_at);
    row.push(age === null ? spec.medianAgeYears : Math.min(age / 365, AGE_CAP_YEARS));
  }
  if (spec.useCats) {
    for (const c of spec.dummyCats) row.push(p.category === c ? 1 : 0);
  }
  return row;
}

function predictRow(row: number[], coef: number[]): number {
  let s = 0;
  for (let i = 0; i < coef.length; i++) s += row[i]! * coef[i]!;
  return s;
}

/** Holdout R² when fitting on `train` and scoring on `test`. */
function holdoutR2(train: SnapshotProtocol[], test: SnapshotProtocol[], asOf: string, spec: DesignSpec): { r2: number; medAbs: number } {
  const x = train.map((p) => featureRow(p, asOf, spec));
  const y = train.map((p) => Math.log10(p.mcap_usd!));
  const coef = ols(x, y);
  const yt = test.map((p) => Math.log10(p.mcap_usd!));
  const pt = test.map((p) => predictRow(featureRow(p, asOf, spec), coef));
  return { r2: rSquared(yt, pt), medAbs: medianAbsLogError(yt, pt) };
}

export interface ModelReport {
  fit: OlsFit;
  /** Two-way split-half holdout, A->B then B->A. */
  holdout: { r2_ab: number; r2_ba: number; med_abs_ab: number; med_abs_ba: number };
  /** Terms the holdout rejected, with the reason the dashboard prints. */
  dropped: string[];
  /** Every candidate tried and its mean holdout R², best first. */
  candidates: { label: string; meanHoldoutR2: number }[];
  calibrationN: number;
  medianAgeYears: number;
}

/**
 * Fit the value model and pick its terms by split-half holdout. Candidates
 * are compared on the mean of the two holdout R²s; the simplest candidate
 * within 0.005 of the best wins, so a term must earn its keep.
 */
export function fitValueModel(calibration: SnapshotProtocol[], asOf: string): { spec: DesignSpec; report: ModelReport } {
  const knownAges = calibration
    .map((p) => ageDays(asOf, p.listed_at))
    .filter((a): a is number => a !== null)
    .map((a) => Math.min(a / 365, AGE_CAP_YEARS));
  const medianAgeYears = median(knownAges);
  const catCounts = new Map<string, number>();
  for (const p of calibration) if (p.category) catCounts.set(p.category, (catCounts.get(p.category) ?? 0) + 1);
  const dummyCats = [...catCounts.entries()]
    .filter(([, n]) => n >= 8)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([c]) => c);

  const halfA = calibration.filter((p) => hashHalf(p.slug) === 0);
  const halfB = calibration.filter((p) => hashHalf(p.slug) === 1);

  const variants: { label: string; useGrowth: boolean; useAge: boolean; useCats: boolean }[] = [
    { label: 'logTVL + growth + age + category', useGrowth: true, useAge: true, useCats: true },
    { label: 'logTVL + growth + age', useGrowth: true, useAge: true, useCats: false },
    { label: 'logTVL + growth + category', useGrowth: true, useAge: false, useCats: true },
    { label: 'logTVL + age + category', useGrowth: false, useAge: true, useCats: true },
    { label: 'logTVL + growth', useGrowth: true, useAge: false, useCats: false },
    { label: 'logTVL + age', useGrowth: false, useAge: true, useCats: false },
    { label: 'logTVL only', useGrowth: false, useAge: false, useCats: false },
  ];
  const scored = variants.map((v) => {
    const spec: DesignSpec = { dummyCats, medianAgeYears, useGrowth: v.useGrowth, useAge: v.useAge, useCats: v.useCats };
    const ab = holdoutR2(halfA, halfB, asOf, spec);
    const ba = holdoutR2(halfB, halfA, asOf, spec);
    return { ...v, spec, mean: (ab.r2 + ba.r2) / 2, ab, ba };
  });
  scored.sort((a, b) => b.mean - a.mean);
  const best = scored[0]!;
  // Prefer the simplest candidate within 0.005 of the best mean holdout R².
  const simplest = [...scored]
    .filter((s) => s.mean >= best.mean - 0.005)
    .sort((a, b) => (a.useGrowth ? 1 : 0) + (a.useAge ? 1 : 0) + (a.useCats ? 1 : 0) - ((b.useGrowth ? 1 : 0) + (b.useAge ? 1 : 0) + (b.useCats ? 1 : 0)))[0]!;
  const chosen = simplest;
  const spec = chosen.spec;

  const xAll = calibration.map((p) => featureRow(p, asOf, spec));
  const yAll = calibration.map((p) => Math.log10(p.mcap_usd!));
  const coef = ols(xAll, yAll);
  const predAll = xAll.map((r) => predictRow(r, coef));
  const fit: OlsFit = { features: featureNames(spec), coef, r2: rSquared(yAll, predAll), n: calibration.length };

  const dropped: string[] = [];
  if (!spec.useGrowth) dropped.push('7-day growth: adding it did not raise split-half holdout R², so the fitted value ignores short-term TVL moves.');
  if (!spec.useAge) dropped.push('Age: adding it did not raise split-half holdout R², so the fitted value ignores how long a protocol has run.');
  if (!spec.useCats) dropped.push('Category dummies: adding them did not raise split-half holdout R², so the fitted value ignores category.');
  if (spec.useCats && dummyCats.length > 0) {
    dropped.push(`Categories with fewer than 8 launched protocols in the calibration set share the baseline instead of getting their own dummy.`);
  }

  const report: ModelReport = {
    fit,
    holdout: { r2_ab: chosen.ab.r2, r2_ba: chosen.ba.r2, med_abs_ab: chosen.ab.medAbs, med_abs_ba: chosen.ba.medAbs },
    dropped,
    candidates: scored.map((s) => ({ label: s.label, meanHoldoutR2: Math.round(s.mean * 10000) / 10000 })),
    calibrationN: calibration.length,
    medianAgeYears: Math.round(medianAgeYears * 100) / 100,
  };
  return { spec, report };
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

/** Smoothed token-recording rates from the whole snapshot. */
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

export function tokenProbability(p: SnapshotProtocol, asOf: string, table: ProbTable): number {
  const cat = p.category ?? 'Unknown';
  const band = ageBand(ageDays(asOf, p.listed_at));
  if (band !== null) {
    const v = table.byCatBand[`${cat}|${band}`];
    if (v !== undefined) return v;
  }
  return table.byCat[cat] ?? table.globalRate;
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
    growth_multiplier: number;
    maturity_multiplier: number;
    category_effect: number;
    age_years: number | null;
    capital_usd: number;
    hold_days: number;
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
  implied_value_usd: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  capital_usd: number;
  hold_days: number;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** A pre-token protocol the watchlist rule sets aside: not a launch candidate. */
export interface SetAsideEntry {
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
  fit_r2: number;
  dropped: string[];
  candidates: { label: string; meanHoldoutR2: number }[];
  rows: RadarRow[];
  live: LiveRow[];
  live_all: LiveRow[];
  /** Pre-token protocols set aside by the watchlist rule, largest TVL first. Not board rows. */
  setAside: SetAsideEntry[];
  set_aside_size: number;
}

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

/** The full build: fit, score every rankable pre-token protocol, rank by expected value. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData; report: ModelReport } {
  const calibration = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0);
  const { spec, report } = fitValueModel(calibration, snapshot.as_of);
  const probTable = buildProbTable(snapshot);

  const coefByFeature = new Map(report.fit.features.map((f, i) => [f, report.fit.coef[i]!]));
  const growthCoef = coefByFeature.get('growth') ?? 0;
  const ageCoef = coefByFeature.get('age_years') ?? 0;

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

  const scored = [...chosen.values()].filter((p) => !setAsideSlugs.has(p.slug)).map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const row = featureRow(p, snapshot.as_of, spec);
    const fitted = Math.pow(10, predictRow(row, report.fit.coef));
    const prob = tokenProbability(p, snapshot.as_of, probTable);
    const growthPct = p.change_7d === null ? 0 : clamp(p.change_7d, GROWTH_FLOOR, GROWTH_CAP);
    const growthMult = Math.pow(10, growthCoef * (growthPct / 100));
    const ageYears = age === null ? spec.medianAgeYears : Math.min(age / 365, AGE_CAP_YEARS);
    const maturityMult = Math.pow(10, ageCoef * ageYears);
    const catEffect = spec.useCats && p.category ? (coefByFeature.get(`cat:${p.category}`) ?? 0) : 0;
    const expected = Math.max(1, Math.round(fitted * prob));
    return { p, age, fitted, prob, growthMult, maturityMult, catEffect, ageYears, expected };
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
      token_probability: s.prob,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      category_effect: round4(s.catEffect),
      age_years: Math.round(s.ageYears * 100) / 100,
      capital_usd: capitalFor(s.p),
      hold_days: holdDaysFor(s.age),
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));

  const liveAll: LiveRow[] = snapshot.protocols
    .filter((p) => !isPreToken(p) && p.mcap_usd !== null)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d }));
  const live: LiveRow[] = [...liveAll]
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS);
  const early = board.filter((r) => !r.watchlist).length;

  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    calibration_n: calibration.length,
    live_with_mcap: liveAll.length,
    global_token_rate: probTable.globalRate,
    coefficients: report.fit.features.map((f, i) => ({ feature: f, coef: Math.round(report.fit.coef[i]! * 10000) / 10000 })),
    holdout: report.holdout,
    fit_r2: Math.round(report.fit.r2 * 10000) / 10000,
    dropped: report.dropped,
    candidates: report.candidates,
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
      implied_value_usd: r.implied_value_usd,
      growth_multiplier: r.model.growth_multiplier,
      maturity_multiplier: r.model.maturity_multiplier,
      capital_usd: r.model.capital_usd,
      hold_days: r.model.hold_days,
    })),
    live,
    live_all: liveAll,
    setAside,
    set_aside_size: setAside.length,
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
