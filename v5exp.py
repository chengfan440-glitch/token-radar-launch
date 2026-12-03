# v5 experiments — fitted value + odds, validated against v4's published numbers first.
# Run: python3 v5exp.py
# All numbers are median multiplicative miss (median 10^|log10 error|) unless stated.
import json, math
import numpy as np
from scipy.optimize import minimize

SNAP = json.load(open('/home/hatch/workspace/makefun/kits/token-radar-01-kit/input/snapshot.json'))
AS_OF = SNAP['as_of']
DAY = 86400_000

def age_days(listed):
    if listed is None: return None
    import datetime
    a = datetime.date.fromisoformat(AS_OF)
    b = datetime.date.fromisoformat(listed)
    return max(0, (a - b).days)

def fnv(s):
    h = 2166136261
    for ch in s.encode():
        h ^= ch
        h = (h * 16777619) & 0xFFFFFFFF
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
print(f'calibration n={len(cal)}')
ages = [min(a/365, 3) for a in (p['_age'] for p in cal) if a is not None]
MED_AGE = float(np.median(ages))
def age_years(p):
    return MED_AGE if p['_age'] is None else min(p['_age']/365, 3)

def ols_fit(X, y, ridge=None):
    X = np.asarray(X, float); y = np.asarray(y, float)
    k = X.shape[1]
    A = X.T @ X; b = X.T @ y
    if ridge is not None:
        for j, lam in ridge.items():
            A[j, j] += lam
    A[np.diag_indices(k)] += 1e-8
    return np.linalg.solve(A, b)

def r2(y, pred):
    y = np.asarray(y); pred = np.asarray(pred)
    ss = ((y - pred)**2).sum(); st = ((y - y.mean())**2).sum()
    return 1 - ss/st if st else 0.0

def ratio_miss(y, pred):
    return float(np.median(10 ** np.abs(np.asarray(y) - np.asarray(pred))))

def starter_logmcap(p):
    g = 0.0 if p['change_7d'] is None else max(-60, min(120, p['change_7d']))
    gm = 1 + (g/100)*0.5
    age = p['_age'] if p['_age'] is not None else 365
    mm = 0.6 + (min(max(age, 0), 1095)/1095)*0.4
    return math.log10(max(1, p['tvl_usd']*0.25*gm*mm))

def flat_pred(train, test):
    m = float(np.median([p['mcap_usd']/max(1, p['tvl_usd']) for p in train]))
    return [p['_logtvl'] + math.log10(m) for p in test]

# ---------------- feature builders ----------------
def f_logtvl(p): return [1.0, p['_logtvl']]
def f_logtvl2(p): return [1.0, p['_logtvl'], p['_logtvl']**2]
def f_logtvl3(p): return [1.0, p['_logtvl'], p['_logtvl']**2, p['_logtvl']**3]
def f_age(p): return [1.0, p['_logtvl'], age_years(p)]
def f_growth(p): return [1.0, p['_logtvl'], p['_growth']]
def f_growth_direct(p): return None  # handled by special predictor

def make_ols(feat, ridge=None):
    def pred(train, test):
        c = ols_fit([feat(p) for p in train], [math.log10(p['mcap_usd']) for p in train], ridge)
        return [float(np.dot(feat(p), c)) for p in test]
    return pred

def cat_ridge(k):
    def pred(train, test):
        c = ols_fit([f_logtvl(p) for p in train], [math.log10(p['mcap_usd']) for p in train])
        sums = {}
        for p in train:
            r = math.log10(p['mcap_usd']) - (c[0] + c[1]*p['_logtvl'])
            e = sums.setdefault(p['category'] or 'Unknown', [0.0, 0])
            e[0] += r; e[1] += 1
        eff = {cat: (n/(n+k))*(s/n) for cat, (s, n) in sums.items()}
        return [c[0] + c[1]*p['_logtvl'] + eff.get(p['category'] or 'Unknown', 0.0) for p in test]
    return pred

def growth_direct(base_pred):
    def pred(train, test):
        b = base_pred(train, test)
        return [v + math.log10(max(0.05, 1 + p['_growth'])) for v, p in zip(b, test)]
    return pred

def ensemble(a, b, w=0.5):
    def pred(train, test):
        pa = a(train, test); pb = b(train, test)
        return [w*x + (1-w)*y for x, y in zip(pa, pb)]
    return pred

def residual_ridge(lam, use_age=True, use_growth=True, use_chains=True, use_cat=True):
    """Stage 1 logTVL-only; stage 2 ridge on residuals with [age, growth, chains, cat dummies]."""
    def pred(train, test):
        c = ols_fit([f_logtvl(p) for p in train], [math.log10(p['mcap_usd']) for p in train])
        resid = [math.log10(p['mcap_usd']) - (c[0] + c[1]*p['_logtvl']) for p in train]
        cats = sorted(set(p['category'] or 'Unknown' for p in train))
        def feats(p):
            v = []
            if use_age: v.append(age_years(p))
            if use_growth: v.append(p['_growth'])
            if use_chains: v.append(p['_chains'])
            if use_cat:
                for cat in cats: v.append(1.0 if (p['category'] or 'Unknown') == cat else 0.0)
            return v
        X = [feats(p) for p in train]
        # standardize non-dummy features
        X = np.asarray(X, float)
        mu = X.mean(0); sd = X.std(0) + 1e-9
        Xs = (X - mu) / sd
        # ridge on all stage-2 coefs (no intercept: residuals have ~0 mean)
        A = Xs.T @ Xs + lam * np.eye(Xs.shape[1])
        w = np.linalg.solve(A, Xs.T @ np.asarray(resid))
        Xt = np.asarray([feats(p) for p in test], float)
        Xts = (Xt - mu) / sd
        base = [c[0] + c[1]*p['_logtvl'] for p in test]
        return [b + float(np.dot(x, w)) for b, x in zip(base, Xts)]
    return pred

def piecewise_logtvl(knot):
    def feat(p):
        x = p['_logtvl']
        return [1.0, x, max(0.0, x - knot)]
    return make_ols(feat)

# ---------------- test harness ----------------
halfA = [p for p in cal if half(p['slug']) == 0]
halfB = [p for p in cal if half(p['slug']) == 1]
dated = sorted([p for p in cal if p['listed_at'] is not None], key=lambda p: p['listed_at'])
fwd_train, fwd_test = dated[:len(dated)//2], dated[len(dated)//2:]
print(f'halves {len(halfA)}/{len(halfB)}  forward {len(fwd_train)}/{len(fwd_test)}')

def run_tests(predict):
    """Returns dict of ratio misses: loo, ab, ba, fwd + expanding-window forwards."""
    y_all = [math.log10(p['mcap_usd']) for p in cal]
    # LOO
    loo_pred = []
    for i, p in enumerate(cal):
        tr = cal[:i] + cal[i+1:]
        loo_pred.append(predict(tr, [p])[0])
    out = {}
    out['loo'] = ratio_miss(y_all, loo_pred)
    out['loo_r2'] = r2(y_all, loo_pred)
    for label, tr, te in [('ab', halfA, halfB), ('ba', halfB, halfA), ('fwd', fwd_train, fwd_test)]:
        out[label] = ratio_miss([math.log10(p['mcap_usd']) for p in te], predict(tr, te))
        out[label + '_r2'] = r2([math.log10(p['mcap_usd']) for p in te], predict(tr, te))
    # expanding-window walk-forward: train oldest q%, test next 25%
    for q in (25, 50, 75):
        n_tr = int(len(dated) * q / 100)
        tr = dated[:n_tr]; te = dated[n_tr:n_tr + len(dated)//4]
        if len(te) < 5: continue
        out[f'ew{q}'] = ratio_miss([math.log10(p['mcap_usd']) for p in te], predict(tr, te))
    # 10-fold by slug hash
    def fold(slug): return fnv(slug) % 10
    tf = []
    for k in range(10):
        te = [p for p in cal if fold(p['slug']) == k]
        tr = [p for p in cal if fold(p['slug']) != k]
        tf.append(ratio_miss([math.log10(p['mcap_usd']) for p in te], predict(tr, te)))
    out['tenfold'] = float(np.mean(tf))
    return out

def paired_t(challenger_pred, base_pred, tr, te):
    """Paired t on squared log errors: challenger vs base on test rows."""
    y = np.array([math.log10(p['mcap_usd']) for p in te])
    pc = np.array(challenger_pred(tr, te)); pb = np.array(base_pred(tr, te))
    d = (y - pb)**2 - (y - pc)**2  # >0 means challenger better
    n = len(d)
    if n < 3 or d.std(ddof=1) == 0: return float(d.mean()), 0.0
    t = d.mean() / (d.std(ddof=1) / math.sqrt(n))
    return float(d.mean()), float(t)

CANDS = {
    'logTVL only': make_ols(f_logtvl),
    'logTVL + logTVL^2': make_ols(f_logtvl2),
    'logTVL^2 ridge10 (quad only)': make_ols(f_logtvl2, ridge={2: 10.0}),
    'logTVL^2 ridge100 (quad only)': make_ols(f_logtvl2, ridge={2: 100.0}),
    'logTVL^3': make_ols(f_logtvl3),
    'ens 0.5 logTVL + 0.5 logTVL^2': ensemble(make_ols(f_logtvl), make_ols(f_logtvl2)),
    'ens 0.7 logTVL + 0.3 logTVL^2': ensemble(make_ols(f_logtvl), make_ols(f_logtvl2), w=0.7),
    'cat k=64': cat_ridge(64),
    'cat k=64 x (1+g)': growth_direct(cat_ridge(64)),
    'ens logTVL^2 + cat64g': ensemble(make_ols(f_logtvl2), growth_direct(cat_ridge(64))),
    'resid ridge1': residual_ridge(1.0),
    'resid ridge10': residual_ridge(10.0),
    'resid ridge100': residual_ridge(100.0),
    'resid ridge10 no-cat': residual_ridge(10.0, use_cat=False),
    'piecewise knot=8': piecewise_logtvl(8.0),
    'logTVL + growth (no age)': make_ols(f_growth),
}

print('\n=== Fitted value: ratio miss (lower is better) ===')
print(f"{'candidate':38s} {'LOO':>6s} {'AB':>6s} {'BA':>6s} {'FWD':>6s} {'mean4':>6s} {'ew25':>6s} {'ew50':>6s} {'ew75':>6s} {'10fold':>6s}")
results = {}
for label, pred in CANDS.items():
    r = run_tests(pred)
    results[label] = r
    m4 = (r['loo'] + r['ab'] + r['ba'] + r['fwd']) / 4
    print(f"{label:38s} {r['loo']:6.2f} {r['ab']:6.2f} {r['ba']:6.2f} {r['fwd']:6.2f} {m4:6.2f} {r.get('ew25', float('nan')):6.2f} {r.get('ew50', float('nan')):6.2f} {r.get('ew75', float('nan')):6.2f} {r['tenfold']:6.2f}")

# baselines for reference
for label, pred in [('flat median', flat_pred), ('kit starter', lambda tr, te: [starter_logmcap(p) for p in te])]:
    r = run_tests(pred)
    m4 = (r['loo'] + r['ab'] + r['ba'] + r['fwd']) / 4
    print(f"{label:38s} {r['loo']:6.2f} {r['ab']:6.2f} {r['ba']:6.2f} {r['fwd']:6.2f} {m4:6.2f} {r.get('ew25', float('nan')):6.2f} {r.get('ew50', float('nan')):6.2f} {r.get('ew75', float('nan')):6.2f} {r['tenfold']:6.2f}")

print('\n=== Paired t (challenger vs logTVL-only), squared log error, >0 = challenger better ===')
base = CANDS['logTVL only']
for label in ['logTVL + logTVL^2', 'logTVL^2 ridge10 (quad only)', 'ens 0.5 logTVL + 0.5 logTVL^2', 'cat k=64 x (1+g)', 'resid ridge10', 'ens logTVL^2 + cat64g']:
    line = f'{label:38s}'
    for tlabel, tr, te in [('LOO', None, None), ('AB', halfA, halfB), ('BA', halfB, halfA), ('FWD', fwd_train, fwd_test)]:
        if tlabel == 'LOO':
            # paired LOO: predictions per row from each model
            pc = []; pb = []
            for i, p in enumerate(cal):
                trn = cal[:i] + cal[i+1:]
                pc.append(CANDS[label](trn, [p])[0]); pb.append(base(trn, [p])[0])
            y = np.array([math.log10(p['mcap_usd']) for p in cal])
            d = (y - np.array(pb))**2 - (y - np.array(pc))**2
            t = d.mean() / (d.std(ddof=1)/math.sqrt(len(d))) if d.std(ddof=1) else 0.0
            line += f' LOO d={d.mean():+.4f} t={t:+.2f} |'
        else:
            d, t = paired_t(CANDS[label], base, tr, te)
            line += f' {tlabel} d={d:+.4f} t={t:+.2f} |'
    print(line)
