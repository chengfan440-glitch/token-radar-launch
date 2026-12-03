# v5 experiments part 2 — recency-weighted fitted value + odds-model candidates.
# Run: python3 v5exp2.py
import json, math
import numpy as np
from scipy.optimize import minimize

SNAP = json.load(open('/home/hatch/workspace/makefun/kits/token-radar-01-kit/input/snapshot.json'))
AS_OF = SNAP['as_of']

def age_days(listed):
    if listed is None: return None
    import datetime
    return max(0, (datetime.date.fromisoformat(AS_OF) - datetime.date.fromisoformat(listed)).days)

def fnv(s):
    h = 2166136261
    for ch in s.encode():
        h ^= ch; h = (h * 16777619) & 0xFFFFFFFF
    return h
def half(slug): return 0 if fnv(slug) % 2 == 0 else 1
def noise(slug): return (fnv(slug + '|noise') % 1000) / 1000

prots = SNAP['protocols']
for p in prots:
    p['_age'] = age_days(p['listed_at'])
    p['_logtvl'] = math.log10(max(1, p['tvl_usd']))
    p['_growth'] = 0.0 if p['change_7d'] is None else max(-60, min(120, p['change_7d'])) / 100
    p['_chains'] = math.log1p(len(p['chains']))
    p['_pre'] = p['mcap_usd'] is None and not p['gecko_id'] and not p['symbol']
cal = [p for p in prots if p['mcap_usd'] is not None and p['mcap_usd'] > 0]
ages = [min(a/365, 3) for a in (p['_age'] for p in cal) if a is not None]
MED_AGE = float(np.median(ages))
def age_years(p): return MED_AGE if p['_age'] is None else min(p['_age']/365, 3)

def ols_fit(X, y, w=None, ridge=None):
    X = np.asarray(X, float); y = np.asarray(y, float)
    if w is not None:
        sw = np.sqrt(np.asarray(w, float))
        X = X * sw[:, None]; y = y * sw
    k = X.shape[1]
    A = X.T @ X; b = X.T @ y
    if ridge:
        for j, lam in ridge.items(): A[j, j] += lam
    A[np.diag_indices(k)] += 1e-8
    return np.linalg.solve(A, b)

def ratio_miss(y, pred): return float(np.median(10 ** np.abs(np.asarray(y) - np.asarray(pred))))
def r2(y, pred):
    y = np.asarray(y); pred = np.asarray(pred)
    return 1 - ((y-pred)**2).sum()/((y-y.mean())**2).sum()

halfA = [p for p in cal if half(p['slug']) == 0]
halfB = [p for p in cal if half(p['slug']) == 1]
dated = sorted([p for p in cal if p['listed_at'] is not None], key=lambda p: p['listed_at'])
fwd_train, fwd_test = dated[:len(dated)//2], dated[len(dated)//2:]

def run_tests(predict):
    y_all = [math.log10(p['mcap_usd']) for p in cal]
    loo_pred = [predict(cal[:i]+cal[i+1:], [p])[0] for i, p in enumerate(cal)]
    out = {'loo': ratio_miss(y_all, loo_pred), 'loo_r2': r2(y_all, loo_pred)}
    for label, tr, te in [('ab', halfA, halfB), ('ba', halfB, halfA), ('fwd', fwd_train, fwd_test)]:
        yt = [math.log10(p['mcap_usd']) for p in te]
        pt = predict(tr, te)
        out[label] = ratio_miss(yt, pt); out[label+'_r2'] = r2(yt, pt)
    for q in (25, 50, 75):
        n_tr = int(len(dated)*q/100)
        tr = dated[:n_tr]; te = dated[n_tr:n_tr+len(dated)//4]
        if len(te) < 5: continue
        out[f'ew{q}'] = ratio_miss([math.log10(p['mcap_usd']) for p in te], predict(tr, te))
    def fold(slug): return fnv(slug) % 10
    tf = []
    for k in range(10):
        te = [p for p in cal if fold(p['slug']) == k]; tr = [p for p in cal if fold(p['slug']) != k]
        tf.append(ratio_miss([math.log10(p['mcap_usd']) for p in te], predict(tr, te)))
    out['tenfold'] = float(np.mean(tf))
    return out

def f_logtvl(p): return [1.0, p['_logtvl']]
def f_logtvl2(p): return [1.0, p['_logtvl'], p['_logtvl']**2]
def make_ols(feat, ridge=None):
    def pred(train, test):
        c = ols_fit([feat(p) for p in train], [math.log10(p['mcap_usd']) for p in train], ridge=ridge)
        return [float(np.dot(feat(p), c)) for p in test]
    return pred

def wls(tau, feat=f_logtvl):
    """Recency-weighted OLS: weight = exp(-age_years / tau), age = time since listing."""
    def pred(train, test):
        w = [math.exp(-age_years(p)/tau) for p in train]
        c = ols_fit([feat(p) for p in train], [math.log10(p['mcap_usd']) for p in train], w=w)
        return [float(np.dot(feat(p), c)) for p in test]
    return pred

def newest_only(frac, feat=f_logtvl):
    """Fit only on the newest frac of the training rows (by listed_at)."""
    def pred(train, test):
        d = sorted([p for p in train if p['listed_at'] is not None], key=lambda p: p['listed_at'])
        n = max(10, int(len(d)*frac))
        tr = d[-n:]
        c = ols_fit([feat(p) for p in tr], [math.log10(p['mcap_usd']) for p in tr])
        return [float(np.dot(feat(p), c)) for p in test]
    return pred

CANDS = {
    'logTVL only': make_ols(f_logtvl),
    'WLS tau=2y': wls(2.0),
    'WLS tau=1y': wls(1.0),
    'WLS tau=0.5y': wls(0.5),
    'WLS tau=1y + sq': wls(1.0, f_logtvl2),
    'WLS tau=2y + sq': wls(2.0, f_logtvl2),
    'newest 50% only': newest_only(0.5),
    'newest 75% only': newest_only(0.75),
}
print('=== Recency-weighted fitted value ===')
print(f"{'candidate':24s} {'LOO':>6s} {'AB':>6s} {'BA':>6s} {'FWD':>6s} {'mean4':>6s} {'ew25':>6s} {'ew50':>6s} {'ew75':>6s} {'10fold':>6s}")
for label, pred in CANDS.items():
    r = run_tests(pred)
    m4 = (r['loo']+r['ab']+r['ba']+r['fwd'])/4
    print(f"{label:24s} {r['loo']:6.2f} {r['ab']:6.2f} {r['ba']:6.2f} {r['fwd']:6.2f} {m4:6.2f} {r.get('ew25', float('nan')):6.2f} {r.get('ew50', float('nan')):6.2f} {r.get('ew75', float('nan')):6.2f} {r['tenfold']:6.2f}")

# paired t for the most promising recency candidate vs logTVL-only on FWD + LOO
def paired_t(ch, base, tr, te):
    y = np.array([math.log10(p['mcap_usd']) for p in te])
    pc = np.array(ch(tr, te)); pb = np.array(base(tr, te))
    d = (y-pb)**2 - (y-pc)**2
    return float(d.mean()), float(d.mean()/(d.std(ddof=1)/math.sqrt(len(d)))) if d.std(ddof=1) else 0.0
base = CANDS['logTVL only']
for label in ['WLS tau=1y', 'WLS tau=2y', 'WLS tau=1y + sq']:
    d, t = paired_t(CANDS[label], base, fwd_train, fwd_test)
    print(f'paired FWD {label}: d={d:+.4f} t={t:+.2f}')

# ---- drift check: fit slope/intercept on oldest vs newest halves ----
for name, tr in [('oldest half', fwd_train), ('newest half', fwd_test), ('all', cal)]:
    c = ols_fit([f_logtvl(p) for p in tr], [math.log10(p['mcap_usd']) for p in tr])
    print(f'slope/intercept {name}: slope={c[1]:.3f} intercept={c[0]:.3f} n={len(tr)}')

# ================= ODDS =================
print('\n=== Odds model ===')
def sigmoid(z): return 1/(1+math.exp(-max(-30, min(30, z))))

def fit_logistic(train, feat_fn, ridge=50.0, use_cat=False, shrink_k=16):
    y = np.array([0.0 if p['_pre'] else 1.0 for p in train])
    X = np.array([feat_fn(p) for p in train], float)
    k = X.shape[1]
    mu = X.mean(0); sd = X.std(0) + 1e-9
    Xs = (X - mu)/sd
    X1 = np.column_stack([np.ones(len(train)), Xs])
    w = np.zeros(k+1); w[0] = math.log(max(y.mean(), 0.01)/(1-max(y.mean(), 0.01)))
    for _ in range(100):
        pr = np.array([sigmoid(float(np.dot(r, w))) for r in X1])
        g = np.array([float((X1[:, j]*(pr-y)).sum()) + (0 if j == 0 else ridge*w[j]) for j in range(k+1)])
        pw = pr*(1-pr) + 1e-6
        H = (X1 * pw[:, None]).T @ X1
        for j in range(1, k+1): H[j, j] += ridge
        step = np.linalg.solve(H, g)
        w = w - step
        if np.abs(step).max() < 1e-9: break
    cat_off = {}
    if use_cat:
        pr = np.array([sigmoid(float(np.dot(r, w))) for r in X1])
        by = {}
        for i, p in enumerate(train):
            c = p['category'] or 'Unknown'
            e = by.setdefault(c, [0.0, 0, 0.0]); e[0] += y[i]-pr[i]; e[1] += 1; e[2] += pr[i]
        for c, (d, n, pm) in by.items():
            pmn = pm/n; dd = d/n
            cat_off[c] = (n/(n+shrink_k)) * (dd/max(pmn*(1-pmn), 0.05))
    return {'w': w, 'mu': mu, 'sd': sd, 'cat': cat_off, 'k': k}

def logi_predict(model, feat_fn, p):
    x = np.array(feat_fn(p), float)
    z = model['w'][0] + float(np.sum(model['w'][1:] * ((x - model['mu'])/model['sd'])))
    z += model['cat'].get(p['category'] or 'Unknown', 0.0)
    return min(0.99, max(0.01, sigmoid(z)))

def brier_ll(train, test, predict):
    b = 0.0; ll = 0.0
    for p in test:
        y = 0.0 if p['_pre'] else 1.0
        pr = min(0.99, max(0.01, predict(p)))
        b += (pr-y)**2
        ll -= math.log(pr) if y else math.log(1-pr)
    return b/len(test), ll/len(test)

allp = prots
hA = [p for p in allp if half(p['slug']) == 0]
hB = [p for p in allp if half(p['slug']) == 1]
dated_all = sorted([p for p in allp if p['listed_at'] is not None], key=lambda p: p['listed_at'])
of_tr, of_te = dated_all[:len(dated_all)//2], dated_all[len(dated_all)//2:]
print(f'odds splits: halves {len(hA)}/{len(hB)} forward {len(of_tr)}/{len(of_te)} (dated only)')

def odds_feats(p): return [age_years(p), p['_growth'], p['_chains']]

# parent-prefix feature: slug starts with another launched protocol's slug + '-'
launched_slugs = sorted(set(p['slug'] for p in prots if not p['_pre']))
def parent_prefix(p):
    for ls in launched_slugs:
        if len(ls) >= 4 and p['slug'] != ls and p['slug'].startswith(ls) and len(p['slug']) > len(ls) and p['slug'][len(ls)] == '-':
            return 1.0
    return 0.0
hits = [p['slug'] for p in prots if parent_prefix(p) == 1.0]
print('parent-prefix hits:', hits)
# which board rows would it hit? (rankable = pre-token, not CEX, not versioned, not excluded)
VERSIONED = __import__('re').compile(r'\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$')
EXCL_CATS = {'Bridge','Canonical Bridge','Liquid Staking','Liquid Restaking','Restaked BTC','CEX'}
def board_eligible(p):
    if not p['_pre'] or p['category'] == 'CEX' or VERSIONED.search(p['name']): return False
    if p['category'] in EXCL_CATS: return False
    if __import__('re').search(r'\b(wrapped|staked|staking)\b', p['name'], __import__('re').I): return False
    if __import__('re').match(r'^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b', p['name']): return False
    return True
print('parent-prefix hits that are board-eligible:', [s for s in hits if board_eligible(next(p for p in prots if p['slug']==s))])

SPECS = {
    'base rate': None,
    'age': (lambda p: [age_years(p)], False),
    'age+growth': (lambda p: [age_years(p), p['_growth']], False),
    'age+growth+chains': (lambda p: odds_feats(p), False),
    'adopted + cat offset': (lambda p: odds_feats(p), True),
    'adopted + parent-prefix': (lambda p: odds_feats(p)+[parent_prefix(p)], True),
    'adopted + age^2': (lambda p: odds_feats(p)+[age_years(p)**2], True),
    'adopted + noise': (lambda p: odds_feats(p)+[noise(p['slug'])], True),
}
for label, spec in SPECS.items():
    bs = []; lls = []; gbs = []
    for tr, te in [(hA, hB), (hB, hA), (of_tr, of_te)]:
        g = sum(0 if p['_pre'] else 1 for p in tr)/len(tr)
        if spec is None:
            b, ll = brier_ll(tr, te, lambda p: g)
        else:
            feat_fn, use_cat = spec
            m = fit_logistic(tr, feat_fn, use_cat=use_cat)
            b, ll = brier_ll(tr, te, lambda p, m=m, f=feat_fn: logi_predict(m, f, p))
        bs.append(b); lls.append(ll); gbs.append(brier_ll(tr, te, lambda p, g=g: g)[0])
    print(f"{label:28s} Brier AB/BA/FWD {bs[0]:.3f}/{bs[1]:.3f}/{bs[2]:.3f}  LL {lls[0]:.3f}/{lls[1]:.3f}/{lls[2]:.3f}  (global {gbs[0]:.3f}/{gbs[1]:.3f}/{gbs[2]:.3f})")

# ---- Weibull current-status survival for F(a) ----
print('\n=== Weibull current-status survival (global shape k, per-category scale, shrunk) ===')
# Data: for each protocol, age a (years, capped 3) and y = launched (1) / still pre-token (0).
# Model: P(launched by a) = 1 - exp(-(a/lam_cat)^k).  lam_cat = lam * exp(-offset_cat), offset shrunk.
# Fit by MLE on all 758 (train split only inside the test loop).
def weibull_fit(train, shrink=8.0):
    rows = [(age_years(p), 0 if p['_pre'] else 1, p['category'] or 'Unknown') for p in train if p['_age'] is not None]
    cats = sorted(set(c for _, _, c in rows))
    cidx = {c: i for i, c in enumerate(cats)}
    def nll(theta):
        lk, ll = theta[0], math.exp(theta[1])
        offs = theta[2:]
        s = 0.0
        for a, y, c in rows:
            lam = ll*math.exp(-offs[cidx[c]])
            F = 1 - math.exp(-((max(a, 1e-6))/lam)**lk)
            F = min(0.999, max(0.001, F))
            s -= math.log(F) if y else math.log(1-F)
        s += shrink*float(np.sum(np.asarray(offs)**2))
        return s
    x0 = np.array([1.0, math.log(1.5)] + [0.0]*len(cats))
    res = minimize(nll, x0, method='Nelder-Mead', options={'maxiter': 4000, 'xatol': 1e-4, 'fatol': 1e-4})
    lk, ll = res.x[0], math.exp(res.x[1])
    offs = {c: res.x[2+i] for i, c in enumerate(cats)}
    return lk, ll, offs
def weibull_F(model, p):
    lk, ll, offs = model
    a = max(age_years(p), 1e-6)
    lam = ll*math.exp(-offs.get(p['category'] or 'Unknown', 0.0))
    return min(0.99, max(0.01, 1 - math.exp(-((a/lam)**lk))))
for shrink in (8.0, 20.0):
    bs = []; lls = []
    for tr, te in [(hA, hB), (hB, hA), (of_tr, of_te)]:
        m = weibull_fit(tr, shrink=shrink)
        b, ll = brier_ll(tr, te, lambda p, m=m: weibull_F(m, p))
        bs.append(b); lls.append(ll)
    print(f'Weibull shrink={shrink}: Brier AB/BA/FWD {bs[0]:.3f}/{bs[1]:.3f}/{bs[2]:.3f}  LL {lls[0]:.3f}/{lls[1]:.3f}/{lls[2]:.3f}')
    if shrink == 8.0:
        m = weibull_fit(allp, shrink=8.0)
        print(f'  full-fit: shape k={m[0]:.3f} scale lam={m[1]:.3f}y; F(0.5y)={1-math.exp(-((0.5/m[1])**m[0])):.3f} F(1y)={1-math.exp(-((1.0/m[1])**m[0])):.3f} F(2y)={1-math.exp(-((2.0/m[1])**m[0])):.3f} F(3y)={1-math.exp(-((3.0/m[1])**m[0])):.3f}')
