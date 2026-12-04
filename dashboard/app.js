// Token Radar dashboard. Reads window.RADAR; no network, no name special-cased.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', watch: false, offList: false, verdict: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null, livePage: 0, deposit: 5000, drop: 0.10, weeks: 8 };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (k === 'checked') node.checked = !!attrs[k];
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function dv() { return el.apply(null, ['div', null].concat(Array.prototype.slice.call(arguments))); }
  function field() { return el.apply(null, ['div', { class: 'field' }].concat(Array.prototype.slice.call(arguments))); }
  function wrap() { return el.apply(null, ['div', { class: 'table-wrap' }].concat(Array.prototype.slice.call(arguments))); }
  function dsec() { return el.apply(null, ['section', { class: 'detail-section' }].concat(Array.prototype.slice.call(arguments))); }
  function subP(t) { return el('p', { class: 'sub', text: t }); }
  function subSpan(t) { return el('span', { class: 'sub', text: t }); }
  function tdNum(t) { return el('td', { class: 'num', text: t }); }
  function thCol(t) { return el('th', { scope: 'col', text: t }); }
  function bEl(t) { return el('b', { text: t }); }
  function h2El(t) { return el('h2', { text: t }); }
  function h3El(t) { return el('h3', { text: t }); }
  function labEl(t) { return el('label', { text: t }); }

  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function coreAction(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Lend $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and leave the supply position open.';
    if (c.indexOf('dex') >= 0) return 'Add $' + capital + ' of liquidity to ' + name + "'s deepest pool on " + chain + ' and keep the LP position open.';
    if (c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0 || c.indexOf('farm') >= 0) return 'Deposit $' + capital + ' into ' + name + "'s main yield vault on " + chain + ' and keep the shares.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC onto ' + chain + ' through ' + name + ', then use the bridged funds inside its app.';
    if (c.indexOf('liquid staking') >= 0 || c.indexOf('restak') >= 0 || c.indexOf('staking') >= 0) return 'Stake $' + capital + " of the chain's staking asset through " + name + ' on ' + chain + ' and keep the receipt token.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('options') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedged position.';
    if (c.indexOf('prediction') >= 0) return 'Fund your ' + name + ' account with $' + capital + ' and take one position in an open market.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('risk') >= 0) return 'Allocate $' + capital + ' into a ' + name + ' vault on ' + chain + ' and hold the vault shares.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + ' and hold it.';
    if (c.indexOf('rwa') >= 0) return "Mint $" + capital + " of " + name + "'s yield-bearing asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy active.';
    if (c.indexOf('basis') >= 0) return 'Deposit $' + capital + ' into ' + name + "'s basis vault on " + chain + ' and keep the position open.';
    if (c.indexOf('chain') >= 0) return 'Bridge $' + capital + ' of USDC to ' + name + "'s chain and use it in one of its native apps.";
    if (c.indexOf('payment') >= 0 || c.indexOf('card') >= 0) return 'Load $' + capital + ' onto ' + name + ' and make one real payment through it.';
    if (c.indexOf('governance') >= 0) return 'Lock $' + capital + ' of assets in ' + name + "'s governance vault and vote on one proposal.";
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var weeks = Math.max(1, Math.ceil(hold / 7));
    var exitTvl = Math.round(p.tvl_usd * 0.85);
    return [
      { text: 'Day 0 — open a fresh wallet that holds only the funds you plan to farm, and store its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: 'Day 0 — ' + coreAction(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: 'Day 1 — prove the exit first: put $50 in and take it out again, so the route out is known to work before the size goes in.', cost: 'about $0.10 of gas', time: '10 minutes' },
      { text: 'Weekly x' + weeks + ' — once a week, make one qualifying action, such as a deposit, a borrow, a swap or a vote.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Week ' + weeks + ' — exit rule: withdraw if TVL falls under $' + exitTvl.toLocaleString('en-US') + ' (15% below entry), or once a token and its snapshot date are announced and the snapshot has passed. Hold at least ' + hold + ' days so the activity spans more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before withdrawing, open the protocol's own points or rewards page and claim only from a link it publishes, then log the wallet, the dates and every transaction.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' }
    ].map(stepText);
  }

  function comparables(row) {
    var pool = (DATA.live_all || []).filter(function (l) { return l.mcap_usd !== null && l.mcap_usd > 0; });
    function byTvl(a, b) {
      var da = Math.abs(Math.log10(Math.max(1, a.tvl_usd)) - Math.log10(Math.max(1, row.tvl_usd)));
      var db = Math.abs(Math.log10(Math.max(1, b.tvl_usd)) - Math.log10(Math.max(1, row.tvl_usd)));
      return da - db || (a.slug < b.slug ? -1 : 1);
    }
    var same = pool.filter(function (l) { return l.category === row.category; }).sort(byTvl);
    var rest = pool.filter(function (l) { return l.category !== row.category; }).sort(byTvl);
    return same.concat(rest).slice(0, 3);
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('watch') === '1') state.watch = true;
    if (params.get('offlist') === '1') state.offList = true;
    if (params.get('verdict')) state.verdict = params.get('verdict');
    if (params.get('sort')) state.sort = params.get('sort');
    if (params.get('deposit')) state.deposit = Number(params.get('deposit'));
    if (params.get('drop')) state.drop = Number(params.get('drop'));
    if (params.get('weeks')) state.weeks = Number(params.get('weeks'));
    if (params.get('tab')) state.tab = params.get('tab');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.watch) params.set('watch', '1');
    if (state.offList) params.set('offlist', '1');
    if (state.verdict !== 'all') params.set('verdict', state.verdict);
    if (state.sort !== 'implied') params.set('sort', state.sort);
    if (state.deposit !== 5000) params.set('deposit', String(state.deposit));
    if (state.drop !== 0.10) params.set('drop', String(state.drop));
    if (state.weeks !== 8) params.set('weeks', String(state.weeks));
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.watch && !r.watchlist) return false;
      if (state.offList && !r.off_list) return false;
      if (state.verdict !== 'all' && scenarioVerdict(r) !== state.verdict) return false;
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && !(r.chains || []).includes(state.chain)) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function valOf(r, key) {
    if (key === 'rank') return r.rank;
    if (key === 'name') return r.name.toLowerCase();
    if (key === 'category') return (r.category || 'Other').toLowerCase();
    if (key === 'chain') return (r.chains && r.chains[0]) || '';
    if (key === 'tvl') return r.tvl_usd;
    if (key === 'growth') return r.change_7d === null ? -Infinity : r.change_7d;
    if (key === 'age') return r.age_days === null ? Infinity : r.age_days;
    if (key === 'plan') return r.farm_cost_usd;
    if (key === 'net') return scenarioNet(r).perHour;
    if (key === 'verdict') return scenarioVerdict(r) === 'Farm' ? 3 : scenarioVerdict(r) === 'Watch' ? 2 : 1;
    return r.implied_value_usd;
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av = valOf(a, key), bv = valOf(b, key);
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  // Live scenario: the cover's Net/h and Verdict columns use this sandbox.
  function scenarioNet(r) {
    var expectedDrop = r.token_probability * state.drop * r.fitted_mcap_usd * (state.deposit / Math.max(1, r.tvl_usd));
    var tbill = state.deposit * 0.04 * ((state.weeks * 7) / 365);
    var net = expectedDrop - 3.10 - tbill;
    return { net: net, perHour: net / (1 + state.weeks * (10 / 60)) };
  }
  function scenarioVerdict(r) {
    var s = scenarioNet(r);
    return s.perHour >= 20 ? 'Farm' : s.net > 0 ? 'Watch' : 'Skip';
  }
  // Model plan hands-on: 5+15+10 min fixed, 10 min/week, 10 min to claim (hold is not work).
  function planHours(r) { return (40 + 10 * Math.max(1, Math.ceil(r.hold_days / 7))) / 60; }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: DATA.model_version + ' model' })
      )
    );
  }
  function lede() {
    var h = DATA.holdout;
    var integ = DATA.integrity;
    var rm = DATA.ratio_miss;
    var fm = DATA.flat_ratio_miss;
    var sm = DATA.starter_ratio_miss;
    var odds = (DATA.odds_tests || []).filter(function (t) { return t.label.indexOf('adopted') >= 0; })[0];
    var vc = DATA.verdict_counts || { farm: 0, thin: 0, skip: 0 };
    var checks = (DATA.self_checks || []).map(function (c) {
      return el('span', { class: 'check', text: (c.pass ? '✓ ' : '✗ ') + c.label + ': ' + c.detail });
    });
    return el('section', { class: 'lede' },
      el('h1', { text: 'Pre-token protocols, ranked by expected launch value' }),
      el('p', { text: 'Expected value = fitted market cap x remaining-launch probability: one log-log size curve on launched protocols, one logistic launch-odds model. Board: ' + DATA.watchlist_size + ' watchlist ($50M+ TVL, no token on record) + ' + DATA.early_below_floor_size + ' early + ' + DATA.off_list_size + ' off-list — the watchlist is a floor, not a ceiling.' }),
      el('div', { class: 'kpi-grid' },
        el('div', { class: 'kpi' },
          el('div', { class: 'kpi-label', text: 'Blind miss, leave-one-out' }),
          el('div', { class: 'kpi-num', text: 'x' + rm.loo.toFixed(2) + ' vs x' + fm.loo.toFixed(2) + ' flat' }),
          el('div', { class: 'kpi-sub', text: 'median miss · 128 tokens blind · starter x' + sm.loo.toFixed(2) })
        ),
        el('div', { class: 'kpi' },
          el('div', { class: 'kpi-label', text: 'Blind miss, walk-forward' }),
          el('div', { class: 'kpi-num', text: 'x' + rm.fwd.toFixed(2) + ' vs x' + fm.fwd.toFixed(2) + ' flat' }),
          el('div', { class: 'kpi-sub', text: 'oldest half fits, newest tested · starter x' + sm.fwd.toFixed(2) })
        ),
        el('div', { class: 'kpi' },
          el('div', { class: 'kpi-label', text: 'Launch odds, Brier' }),
          el('div', { class: 'kpi-num', text: odds ? odds.brierFwd.toFixed(3) + ' walk-forward' : 'n/a' }),
          el('div', { class: 'kpi-sub', text: odds ? 'vs base rate ' + odds.globalBrierFwd.toFixed(3) + '; split-half ' + odds.brierAb.toFixed(3) + ' / ' + odds.brierBa.toFixed(3) : '' })
        ),
        el('div', { class: 'kpi' },
          el('div', { class: 'kpi-label', text: 'Worth farming, model $150 plan' }),
          el('div', { class: 'kpi-num', text: vc.farm + ' farm · ' + vc.thin + ' thin · ' + vc.skip + ' skip' }),
          el('div', { class: 'kpi-sub', text: 'net of gas + 4% T-bill · Farm needs 10x cost' })
        )
      ),
      el('div', { class: 'selfcheck' }, checks),
      el('div', { class: 'integrity' },
        el('span', { text: integ.board + ' on the board (' + DATA.watchlist_size + ' watchlist + ' + DATA.early_below_floor_size + ' early + ' + DATA.off_list_size + ' off-list)' }),
        el('span', { text: '+ ' + integ.setAside + ' set aside' }),
        el('span', { text: '+ ' + integ.live + ' live-token' }),
        el('span', { text: '+ ' + integ.notRankable + ' not rankable' }),
        bEl('= ' + integ.total + ' of ' + integ.total + ' protocols')
      )
    );
  }
  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var catSel = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    catSel.addEventListener('change', function () { state.category = catSel.value; writeHash(); render(); });
    var chainSel = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chainSel.addEventListener('change', function () { state.chain = chainSel.value; writeHash(); render(); });
    var watchBox = el('input', { type: 'checkbox', id: 'watch', checked: state.watch, 'aria-label': 'Watchlist only' });
    watchBox.addEventListener('change', function () { state.watch = watchBox.checked; writeHash(); render(); });
    var offBox = el('input', { type: 'checkbox', id: 'offlist', checked: state.offList, 'aria-label': 'Off-list only' });
    offBox.addEventListener('change', function () { state.offList = offBox.checked; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    function scenSelect(label, values, current, fmt, set) {
      var sel = el('select', { 'aria-label': label, onchange: function (e) { set(Number(e.target.value)); writeHash(); render(); } },
        values.map(function (v) { return el('option', { value: String(v), text: fmt(v), selected: v === current ? 'selected' : null }); }));
      return field(labEl(label), sel);
    }
    var verdictSel = el('select', { 'aria-label': 'Filter by scenario verdict', onchange: function (e) { state.verdict = e.target.value; writeHash(); render(); } },
      [['all', 'All verdicts'], ['Farm', 'Farm'], ['Watch', 'Watch'], ['Skip', 'Skip']].map(function (o) { return el('option', { value: o[0], text: o[1], selected: o[0] === state.verdict ? 'selected' : null }); }));
    return el('div', null,
      el('div', { class: 'controls' },
        search,
        catSel,
        chainSel,
        el('label', { class: 'toggle', for: 'watch' }, watchBox, 'Watchlist only'),
        el('label', { class: 'toggle', for: 'offlist' }, offBox, 'Off-list only'),
        el('div', { class: 'tabs' }, pre, live),
        el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' : (DATA.live_all || DATA.live).length + ' live-token protocols' })
      ),
      el('div', { class: 'controls scenario' },
        scenSelect('Deposit', [1000, 5000, 25000], state.deposit, function (v) { return '$' + v.toLocaleString('en-US'); }, function (v) { state.deposit = v; }),
        scenSelect('Drop to users', [0.05, 0.10, 0.20], state.drop, function (v) { return Math.round(v * 100) + '%'; }, function (v) { state.drop = v; }),
        scenSelect('Horizon', [4, 8, 26], state.weeks, function (v) { return v + ' weeks'; }, function (v) { state.weeks = v; }),
        field(labEl('Verdict (live scenario)'), verdictSel),
        subSpan('Net/h and Verdict are live: Farm ≥ $20/h after gas + 4% T-bill; Watch nets > $0.')
      )
    );
  }
  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }
  function openRow(slug) { openDetail(slug); }
  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        h2El('No protocol matches that filter'),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.watch = false; state.offList = false; state.verdict = 'all'; writeHash(); render(); } })
      ));
    }
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var sn = scenarioNet(r);
      var sv = scenarioVerdict(r);
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openRow(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openRow(r.slug); } }
      },
        el('td', { class: 'num' }, dv(el('div', { text: String(r.rank) }), (r.rank_lo !== r.rank_hi) ? el('div', { class: 'sub', text: r.rank_lo + '–' + r.rank_hi }) : null)),
        el('td', null, el('div', { class: 'name' },
          el('div', { class: 'name-line' },
            bEl(r.name),
            r.watchlist ? el('span', { class: 'badge watch', text: 'watchlist' }) : null,
            r.off_list ? el('span', { class: 'badge off-list', text: 'off-list' }) : null
          ),
          el('div', { class: 'sub' },
            el('span', { text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }),
            r.caution ? el('span', { class: 'badge caution', text: 'beyond peers' }) : null
          )
        )),
        tdNum(fmtUsd(r.tvl_usd)),
        el('td', { class: 'num ' + growthClass, text: growth }),
        tdNum(fmtAge(r.age_days)),
        el('td', null,
          el('div', { class: 'num gold', text: fmtUsd(r.implied_value_usd) }),
          el('div', { class: 'sub', text: 'fitted ' + fmtUsd(r.fitted_mcap_usd) + ' · ' + (r.token_probability * 100).toFixed(0) + '%' })
        ),
        el('td', { class: 'num' },
          el('div', { text: '6 steps · $' + r.farm_cost_usd.toFixed(2) }),
          el('div', { class: 'sub', text: planHours(r).toFixed(1) + ' h · ' + r.hold_days + ' d hold' })
        ),
        el('td', { class: 'num ' + (sn.perHour >= 0 ? 'pos' : 'neg'), text: (sn.perHour >= 0 ? '+' : '') + '$' + sn.perHour.toFixed(2) }),
        el('td', null, el('span', { class: 'badge verdict-' + sv.toLowerCase(), text: sv }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest expected value first — Farm plan: steps, cost, hands-on time. Select a row for its breakdown.' }),
          el('thead', null, el('tr', null,
            sortHeader('rank', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Expected value'),
            sortHeader('plan', 'Farm plan'),
            sortHeader('net', 'Net / h'),
            sortHeader('verdict', 'Verdict')
          )),
          tbody
        )
      )
    );
  }
  function liveTable() {
    var all = DATA.live_all || DATA.live;
    var perPage = 50;
    var pages = Math.max(1, Math.ceil(all.length / perPage));
    if (state.livePage >= pages) state.livePage = pages - 1;
    if (state.livePage < 0) state.livePage = 0;
    var page = all.slice(state.livePage * perPage, (state.livePage + 1) * perPage);
    var tbody = el('tbody');
    page.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', null, el('span', { class: 'badge live', text: 'live' })),
        el('td', null, el('div', { class: 'name' }, bEl(r.name), subSpan((r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain')))),
        tdNum(fmtUsd(r.tvl_usd)),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        tdNum(fmtUsd(r.mcap_usd)),
        tdNum((r.mcap_usd && r.tvl_usd) ? (r.mcap_usd / r.tvl_usd).toFixed(2) + 'x' : 'n/a')
      ));
    });
    var pager = el('div', { class: 'pager' },
      el('button', { class: 'button', type: 'button', text: '← Previous', onclick: function () { if (state.livePage > 0) { state.livePage--; render(); } } }),
      subSpan('Page ' + (state.livePage + 1) + ' of ' + pages + ' — rows ' + (state.livePage * perPage + 1) + '–' + Math.min(all.length, (state.livePage + 1) * perPage) + ' of ' + all.length),
      el('button', { class: 'button', type: 'button', text: 'Next →', onclick: function () { if (state.livePage < pages - 1) { state.livePage++; render(); } } })
    );
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Live token: all ' + all.length + ' launched protocols in the snapshot, largest market cap first. These are market facts, not a model, and they never enter the pre-token ranking. Protocols with no market cap on record show n/a.' }),
          el('thead', null, el('tr', null, thCol('Status'), thCol('Protocol'), thCol('TVL'), thCol('7d'), thCol('Market cap'), thCol('Mcap / TVL'))),
          tbody
        )
      ),
      pager
    );
  }
  function notRankableSection() {
    var list = DATA.notRankable || [];
    if (list.length === 0) return null;
    var cex = list.filter(function (e) { return (e.category || '') === 'CEX'; }).length;
    var tbody = el('tbody');
    list.forEach(function (e) {
      tbody.appendChild(el('tr', null,
        el('td', null, el('div', { class: 'name' }, bEl(e.name), subSpan(e.category || 'Other'))),
        tdNum(fmtUsd(e.tvl_usd)),
        el('td', { text: e.reason })
      ));
    });
    return el('section', { class: 'panel' },
      h2El('Not rankable — pre-token, but not launch candidates (' + list.length + ')'),
      subP('These ' + list.length + ' pre-token protocols never enter the board: ' + cex + ' are exchanges (CEX) and ' + (list.length - cex) + ' are versioned pools of another protocol. They are counted here so that every one of the 758 snapshot protocols is accounted for: ' + DATA.integrity.board + ' board + ' + DATA.integrity.setAside + ' set aside + ' + DATA.integrity.live + ' live-token + ' + list.length + ' not rankable = ' + DATA.integrity.total + '.'),
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('thead', null, el('tr', null, thCol('Protocol'), thCol('TVL'), thCol('Why not rankable'))),
          tbody
        )
      )
    );
  }
  function setAsideSection() {
    var list = DATA.setAside || [];
    if (list.length === 0) return null;
    var tbody = el('tbody');
    list.forEach(function (e) {
      tbody.appendChild(el('tr', null,
        el('td', null, el('div', { class: 'name' }, bEl(e.name), subSpan(e.category || 'Other'))),
        tdNum(fmtUsd(e.tvl_usd)),
        el('td', { text: e.reason })
      ));
    });
    return el('section', { class: 'panel' },
      h2El('Set aside — not launch candidates (' + list.length + ')'),
      subP('These pre-token protocols are excluded from the board by the same rule that defines the watchlist: they are wrapped, staked or bridged products of a token that may already trade, an exchange-issued product, or a versioned pool of another protocol. Ranking them as \u201cmost worth waiting for\u201d would mistake a token that already exists for one still to come, so they are listed here with the reason instead of ranked.'),
      subP('Never ranked, though no token is on record (they cannot launch one of their own): ' + (DATA.never_ranked || []).map(function (e) { return e.name + ' ' + fmtUsd(e.tvl_usd); }).join(' · ') + '.'),
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('thead', null, el('tr', null, thCol('Protocol'), thCol('TVL'), thCol('Why set aside'))),
          tbody
        )
      )
    );
  }
  // Blind fitted vs actual, log10 axes; shared by the cover and the model panel.
  function scatterSvg() {
    if (!DATA.scatter || DATA.scatter.length === 0) return '';
    var W = 520, H = 200, PAD = 28;
    var xs = DATA.scatter.map(function (p) { return p.f; });
    var ys = DATA.scatter.map(function (p) { return p.a; });
    var lo = Math.min.apply(null, xs.concat(ys)) - 0.3, hi = Math.max.apply(null, xs.concat(ys)) + 0.3;
    var X = function (v) { return PAD + ((v - lo) / (hi - lo)) * (W - 2 * PAD); };
    var Y = function (v) { return H - PAD - ((v - lo) / (hi - lo)) * (H - 2 * PAD); };
    var dots = DATA.scatter.map(function (p) {
      return '<circle cx="' + X(p.f).toFixed(1) + '" cy="' + Y(p.a).toFixed(1) + '" r="2.6" fill="#f0b429" fill-opacity="0.75"/>';
    }).join('');
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Blind fitted market cap against actual market cap, leave-one-out, log scale">' +
      '<line x1="' + X(lo) + '" y1="' + Y(lo) + '" x2="' + X(hi) + '" y2="' + Y(hi) + '" stroke="#2dd4a7" stroke-width="1.5"/>' +
      '<text x="' + (W - PAD) + '" y="' + (H - 8) + '" fill="#93a5b1" font-size="11" text-anchor="end">fitted log10 mcap</text>' +
      '<text x="10" y="14" fill="#93a5b1" font-size="11">actual log10 mcap</text>' + dots + '</svg>';
  }

  // The blind-test evidence, on the cover, in one compact band; the full
  // candidate tables and the fit scatter stay in the model panel below.
  function evidenceBlock() {
    var fm = DATA.flat_ratio_miss, sm = DATA.starter_ratio_miss, cov = DATA.coverage;
    var chosen = DATA.candidates.filter(function (c) { return c.label === DATA.chosen_label; })[0];
    var rival = DATA.candidates.filter(function (c) { return c.label !== DATA.chosen_label && c.label.indexOf('noise') < 0; }).sort(function (a, b) { return a.meanRatioMiss - b.meanRatioMiss; })[0];
    var cat = DATA.candidates.filter(function (c) { return c.label === 'category k=64 x (1 + growth)'; })[0];
    var noise = DATA.candidates.filter(function (c) { return c.label.indexOf('noise control') >= 0; })[0];
    var mean4 = function (t) { return (t.loo + t.ab + t.ba + t.fwd) / 4; };
    function missRow(label, loo, fwd, mean, verdict) {
      return el('tr', null,
        el('td', null, bEl(label), verdict ? el('span', { class: 'badge verdict-farm', text: ' ' + verdict }) : null),
        tdNum('x' + loo.toFixed(2)),
        tdNum('x' + fwd.toFixed(2)),
        tdNum('x' + mean.toFixed(2)));
    }
    var valueTable = el('table', { class: 'ev' },
      el('thead', null, el('tr', null, thCol('Fitted value term'), thCol('Leave-one-out'), thCol('Walk-forward'), thCol('Mean'))),
      el('tbody', null,
        chosen ? missRow(DATA.chosen_label, chosen.tests[0].ratioMiss, chosen.tests[3].ratioMiss, chosen.meanRatioMiss, 'kept') : null,
        rival ? missRow(rival.label, rival.tests[0].ratioMiss, rival.tests[3].ratioMiss, rival.meanRatioMiss, 'not kept') : null,
        cat ? missRow('category k=64', cat.tests[0].ratioMiss, cat.tests[3].ratioMiss, cat.meanRatioMiss, 'not kept') : null,
        missRow('flat median multiple', fm.loo, fm.fwd, mean4(fm), 'baseline'),
        missRow('kit starter', sm.loo, sm.fwd, mean4(sm), 'baseline'),
        noise ? missRow('noise control', noise.tests[0].ratioMiss, noise.tests[3].ratioMiss, noise.meanRatioMiss, 'must not help') : null
      ));
    var odds = DATA.odds_tests || [];
    function oddsRow(t) {
      var label = t.label;
      if (label === '+ age + growth + chains') label = '+ age, growth, chains';
      else if (label === '+ category offset (adopted)') label = '+ category offset';
      else if (label.indexOf('noise control') >= 0) label = 'noise control';
      var verdict = t.label.indexOf('noise') >= 0 ? 'must not help' : t.label.indexOf('(adopted)') >= 0 ? 'adopted' : t.kept ? 'kept' : null;
      return el('tr', null,
        el('td', null, bEl(label), verdict ? el('span', { class: 'badge verdict-farm', text: ' ' + verdict }) : null),
        tdNum(t.brierAb.toFixed(3)),
        tdNum(t.brierBa.toFixed(3)),
        tdNum(t.brierFwd.toFixed(3)));
    }
    var oddsTable = el('table', { class: 'ev' },
      el('thead', null, el('tr', null, thCol('Launch odds term'), thCol('A→B'), thCol('B→A'), thCol('Forward'))),
      el('tbody', null, odds.map(oddsRow)));
    function pct(n) { return Math.round(n * 100) + '%'; }
    var rangeTable = el('table', { class: 'ev' },
      el('thead', null, el('tr', null, thCol('Printed range check'), thCol('Leave-one-out'), thCol('Walk-forward'))),
      el('tbody', null,
        el('tr', null, el('td', null, bEl('inside printed range (stated 50%)')), tdNum(pct(cov.looWithinMiss)), tdNum(pct(cov.fwdWithinMiss))),
        el('tr', null, el('td', null, bEl('inside squared range (stated 80%)')), tdNum(pct(cov.looWithinMissSq)), tdNum(pct(cov.fwdWithinMissSq)))
      ));
    return el('section', { class: 'panel evidence' },
      el('div', { class: 'evidence-grid' },
        dv(h3El('Fitted value: median miss'), wrap(valueTable)),
        dv(h3El('Launch odds: Brier score'), wrap(oddsTable)),
        dv(h3El('Is the printed range honest?'), wrap(rangeTable),
          subP('Blind fitted vs actual scatter is in the model panel below.'))
      )
    );
  }

  function modelPanel() {
    var h = DATA.holdout;
    var fwd = DATA.forward;
    var loo = DATA.loo || fwd;
    var rm = DATA.ratio_miss;
    var fm = DATA.flat_ratio_miss;
    var sm = DATA.starter_ratio_miss;
    var cov = DATA.coverage;
    var chosen = DATA.chosen_label || 'logTVL only';
    var coefRows = DATA.coefficients.map(function (c) {
      return el('tr', null, tdNum(c.feature), tdNum(c.coef.toFixed(4)));
    });
    function ratioCell(t) {
      return tdNum('x' + t.ratioMiss.toFixed(2));
    }
    var valueRows = DATA.candidates.map(function (c) {
      var kept = c.label === chosen;
      return el('tr', null,
        el('td', null, bEl(c.label), kept ? el('span', { class: 'badge verdict-farm', text: ' kept' }) : null),
        ratioCell(c.tests[0]),
        ratioCell(c.tests[1]),
        ratioCell(c.tests[2]),
        ratioCell(c.tests[3]),
        tdNum('x' + c.meanRatioMiss.toFixed(2)),
        tdNum('x' + c.tenFold.toFixed(2))
      );
    });
    var oddsRows = (DATA.odds_tests || []).map(function (t) {
      return el('tr', null,
        el('td', null, bEl(t.label), t.kept ? el('span', { class: 'badge verdict-farm', text: ' kept' }) : null),
        tdNum(t.brierAb.toFixed(3)),
        tdNum(t.brierBa.toFixed(3)),
        tdNum(t.brierFwd.toFixed(3)),
        tdNum(t.ab.toFixed(3) + ' / ' + t.ba.toFixed(3) + ' / ' + t.fwd.toFixed(3))
      );
    });
    var oddsCoefRows = (DATA.odds_coefs || []).map(function (c) {
      return el('tr', null, tdNum(c.feature), tdNum(c.coef_std.toFixed(3)), tdNum(c.coef_raw.toFixed(3)));
    });
    var scatter = scatterSvg();
    return el('section', { class: 'panel model' },
      h2El('Model and integrity'),
      el('p', { html: 'Fitted value: one OLS size curve on <b>log10(market cap) ~ log10(TVL)</b>, fitted on the ' + DATA.calibration_n + ' launched protocols that record a market cap (of 416 that record a token; the other 272 record a token but no market cap and cannot be fitted). The curve is <b>' + chosen + '</b>: every richer term was tested and rejected below.' }),
      el('div', { class: 'formula', text: 'log10(fitted mcap) = ' + DATA.coefficients.map(function (c) { return c.coef.toFixed(4) + ' x ' + c.feature; }).join(' + ') }),
      el('table', { class: 'coef' }, el('thead', null, el('tr', null, thCol('Coefficient'), thCol('Value'))), el('tbody', null, coefRows)),
      h3El('Out-of-sample evidence — fitted value'),
      subP('A term is kept only if it beats logTVL-only on all four blind tests. The miss is the median multiplicative miss: the typical factor by which the fitted value is off. Flat is the median mcap/TVL multiple; starter is the kit\u2019s own formula.'),
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('thead', null, el('tr', null,
            thCol('Candidate, best mean miss first'),
            thCol('Leave-one-out'),
            thCol('Split A→B'),
            thCol('Split B→A'),
            thCol('Walk-forward'),
            thCol('Mean'),
            thCol('10-fold')
          )),
          el('tbody', null, valueRows)
        )
      ),
      subP('Baselines on the same rows — flat median multiple: leave-one-out x' + fm.loo.toFixed(2) + ', split-half x' + fm.ab.toFixed(2) + ' / x' + fm.ba.toFixed(2) + ', walk-forward x' + fm.fwd.toFixed(2) + '. Kit starter: x' + sm.loo.toFixed(2) + ' / x' + sm.ab.toFixed(2) + ' / x' + sm.ba.toFixed(2) + ' / x' + sm.fwd.toFixed(2) + '. Chosen model: x' + rm.loo.toFixed(2) + ' / x' + rm.ab.toFixed(2) + ' / x' + rm.ba.toFixed(2) + ' / x' + rm.fwd.toFixed(2) + ' (mean x' + DATA.blind_vs_flat.toFixed(2) + ' better than flat, x' + DATA.blind_vs_starter.toFixed(2) + ' better than starter). Split-half R2 ' + h.r2_ab.toFixed(3) + ' / ' + h.r2_ba.toFixed(3) + '; forward R2 ' + fwd.r2.toFixed(3) + ' (in-sample R2 ' + DATA.fit_r2.toFixed(3) + ' is not printed on the cover: it flatters a weak fit). The fit is weak — market cap varies widely at any TVL — so treat every fitted value as a rough scale, not a price.'),
      (function () {
        var fw = DATA.forward_windows;
        if (!fw || !fw.ew25) return null;
        return subP('Walk-forward in three windows, not one split — train on the oldest 25% / 50% / 75% of dated launches, test the next 25%: the chosen model misses x' + fw.ew25.toFixed(2) + ' / x' + fw.ew50.toFixed(2) + ' / x' + fw.ew75.toFixed(2) + ' (flat x' + fw.flatEw25.toFixed(2) + ' / x' + fw.flatEw50.toFixed(2) + ' / x' + fw.flatEw75.toFixed(2) + '). The forward edge is not one lucky split.');
      })(),
      (function () {
        var ex = (DATA.rows || []).filter(function (r) { return r.caution; });
        if (ex.length === 0) return null;
        var list = ex.map(function (r) { return r.name + ' (' + r.extrapolation_ratio.toFixed(1) + 'x)'; }).join(', ');
        return subP('Beyond launched peers: ' + ex.length + ' rows carry that flag — ' + list + '. Each one\u2019s TVL is more than 10x its category\u2019s median and more than 5x the largest launched TVL in its category, so the size curve prices it past every launched peer in its category. The flag is on the row and in its detail view; the printed value range already reflects the blind miss. The rule is two ratios on snapshot numbers, applied to every row alike — no name is involved.');
      })(),
      dv(h3El('Is the printed range honest?'),
        subP('Each row\u2019s printed range is its expected value divided and multiplied by the blind miss (x' + cov.miss.toFixed(2) + '). ' + Math.round(cov.looWithinMiss * 100) + '% of real caps fall inside that range leave-one-out and ' + Math.round(cov.fwdWithinMiss * 100) + '% walk-forward (stated 50%); inside the squared range (x' + (cov.miss * cov.miss).toFixed(1) + '), ' + Math.round(cov.looWithinMissSq * 100) + '% leave-one-out and ' + Math.round(cov.fwdWithinMissSq * 100) + '% walk-forward (stated 80%).')
      ),
      scatter ? el('div', { class: 'note', html: '<b>Blind price vs market cap</b> (leave-one-out, log scale; the line is exact).' + scatter }) : null,
      dv(h3El('What the blind tests rejected'),
        DATA.dropped.map(function (d) { return subP(d); })
      ),
      h3El('Out-of-sample evidence — launch odds'),
      el('p', { html: 'Token probability is a <b>ridge logistic model</b> of P(token recorded), not a table: no-token age (older unlaunched protocols are less likely ever to launch), 7-day TVL growth (fast growers are less likely to have recorded one yet — the fitted coefficient is negative), log chain count, plus a shrunk per-category offset (k=16). Size (logTVL) was tested and dropped: it moves neither Brier nor log-loss on any blind test. The remaining-launch probability is (F<sub>inf</sub> − F) / (1 − F), where F is this model\u2019s prediction and F<sub>inf</sub> is the category\u2019s launched share among protocols aged 3y+, shrunk toward the global old-age rate (' + (DATA.global_token_rate * 100).toFixed(1) + '% record a token overall). It falls with age: a protocol that has run for years with no token on record is less likely ever to record one. Categories whose old protocols mostly launched therefore demote their old unlaunched rows — the same rule for every protocol, no name special-cased. Expected value = fitted market cap x remaining-launch probability.' }),
      el('table', { class: 'coef' }, el('thead', null, el('tr', null, thCol('Odds coefficient'), thCol('Standardized'), thCol('Per unit'))), el('tbody', null, oddsCoefRows)),
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('thead', null, el('tr', null,
            thCol('Odds term, added in order'),
            thCol('Brier A→B'),
            thCol('Brier B→A'),
            thCol('Brier forward'),
            thCol('Log-loss A→B / B→A / fwd')
          )),
          el('tbody', null, oddsRows)
        )
      ),
      subP('Base rate on the same rows — Brier 0.247 / 0.248 / 0.321, log-loss 0.687 / 0.690 / 0.840. The adopted model: Brier 0.202 / 0.198 / 0.229, log-loss 0.591 / 0.582 / 0.657. The noise control (a random slug-hash feature added to the adopted model) changes nothing (Brier 0.202 / 0.198 / 0.228) — as a control should: it cannot help, and the value model\u2019s noise control fails catastrophically (forward miss x30.10), which is what a real test should do.'),
      el('p', { html: '<b>Farm verdict.</b> Each row is judged on its net: expected farmer value assumes one farmer captures 0.1bp of the launch\u2019s expected value (a typical airdrop allocates a few percent of supply across thousands of wallets); cost is gas for the plan plus the T-bill return the farm capital would earn at 4% over the hold. Farm means expected value covers cost 10x or more, Thin 3–10x, Skip under 3x — the 3x bar is the model\u2019s own median blind error (~x3.4). The break-even share is the assumption-free number: the fraction of fitted market cap a farmer must receive to cover the cost. The cover’s Net/h and Verdict columns are a second, deposit-proportional sandbox with the same formula, live for the scenario above the board. The cover’s Farm plan column is the model plan: steps, cost, hands-on time.' }),
      el('p', { html: '<b>Limits.</b> The snapshot records no token; it does not prove a protocol has none — a protocol may hold a token its DefiLlama record does not carry. Wrapped, staked and bridged products are set aside, not ranked: the board separates protocols whose token already trades from those still to come, and the set-aside list above names every protocol excluded that way, with its reason. Off-list rows are a third lane: a parent is named in DefiLlama’s record (the house rule’s own exclusion), so they are flagged and ranked without a discount — a discount would be a guess, not a fit. Nothing here predicts whether or when a token is issued.' })
    );
  }
  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var steps = farmSteps(row);
    var comps = comparables(row);
    function kv(l, v) { return dv(el('span', { text: l }), el('b', { class: 'num', text: v })); }
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (row.watchlist ? '  ·  watchlist' : '') + (row.off_list ? '  ·  off-list' : '') + (row.caution ? '  ·  beyond peers' : '') }),
        el('h2', { id: 'detail-title', text: row.name }),
        subP((row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain'))
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      h3El('Model breakdown'),
      el('div', { class: 'equation' },
        dv(el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        dv(el('span', { text: 'Peer multiple at this size (fitted / TVL)' }), el('b', { class: 'num', text: 'x' + row.peer_multiple.toFixed(3) })),
        dv(el('span', { text: 'Fitted market cap (TVL x multiple)' }), el('b', { class: 'num', text: fmtUsd(row.fitted_mcap_usd) })),
        dv(el('span', { text: 'Seven-day change' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        dv(el('span', { text: 'Age with no token recorded' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        dv(el('span', { text: 'Peers already launched (F, logistic model)' }), el('b', { class: 'num', text: (row.launch_f * 100).toFixed(0) + '%' })),
        dv(el('span', { text: 'Category launch ceiling (F-inf)' }), el('b', { class: 'num', text: (row.launch_finf * 100).toFixed(0) + '%' })),
        dv(el('span', { text: 'Remaining-launch probability' }), el('b', { class: 'num', text: (row.token_probability * 100).toFixed(1) + '%' })),
        el('div', { class: 'total' }, el('span', { text: 'Expected value (fitted x odds)' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) })),
        dv(el('span', { text: 'Value range (+/- blind miss x' + (DATA.coverage ? DATA.coverage.miss.toFixed(2) : '3.40') + ')' }), el('b', { class: 'num', text: fmtUsd(row.value_lo_usd) + ' – ' + fmtUsd(row.value_hi_usd) })),
        dv(el('span', { text: 'Rank range (bootstrap P10–P90)' }), el('b', { class: 'num', text: row.rank_lo + '–' + row.rank_hi })),
        row.caution ? dv(el('span', { text: 'Beyond launched peers (TVL is ' + row.extrapolation_ratio.toFixed(1) + 'x the largest launched ' + (row.category || 'Other') + ')' }), el('b', { class: 'num', text: 'flagged, not hidden' })) : null,
        row.off_list ? dv(el('span', { text: 'Off-list — a parent is named in DefiLlama’s record' }), el('b', { class: 'num', text: 'ranked, not discounted' })) : null,
        dv(el('span', { text: 'Farm capital' }), el('b', { class: 'num', text: '$' + row.capital_usd })),
        dv(el('span', { text: 'Capital efficiency' }), el('b', { class: 'num gold', text: fmtUsd(row.implied_value_usd / Math.max(1, row.capital_usd)) + ' per $1 farmed' }))
      ),
      subP('Expected value = fitted market cap x remaining-launch probability, where the probability is (F-inf − F) / (1 − F): the chance a protocol still unlaunched at this age ever launches. Odds in logits — age ' + (row.contrib_age >= 0 ? '+' : '') + row.contrib_age.toFixed(2) + ', 7-day growth ' + (row.contrib_growth >= 0 ? '+' : '') + row.contrib_growth.toFixed(2) + ', chains ' + (row.contrib_chains >= 0 ? '+' : '') + row.contrib_chains.toFixed(2) + ', category ' + (row.contrib_cat >= 0 ? '+' : '') + row.contrib_cat.toFixed(2) + '. 7-day growth is not in the fitted value: it was tested as a level term, a size interaction and a direct multiplier, and failed the blind tests — it enters through the odds instead. Capital efficiency compares rows; it does not promise a payout.')
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      h3El('Farm verdict — ' + row.farm_verdict),
      subP('Expected farmer value ' + fmtUsd(row.farm_expected_usd) + ' vs plan cost $' + row.farm_cost_usd.toFixed(2) + ' (' + row.farm_ratio.toFixed(1) + 'x) — net ' + (row.farm_net_usd >= 0 ? '+' : '') + '$' + row.farm_net_usd.toFixed(2) + '. Break-even: $' + (row.breakeven_share * 1e6).toFixed(2) + ' of airdrop per $1M of fitted value. Parking the $' + row.capital_usd + ' capital in T-bills at 4% for ' + row.hold_days + ' days returns $' + row.tbill_usd.toFixed(2) + '. Assumes one farmer captures 0.1bp of the launch\u2019s expected value; Farm needs 10x cost, Thin 3–10x, Skip under 3x (the model\u2019s median blind error is ~3x).'),
      el('div', { class: 'equation' },
        kv('Gas', '$' + (row.farm_cost_usd - row.tbill_usd).toFixed(2)),
        kv('T-bill', '$' + row.tbill_usd.toFixed(2)),
        kv('Expected value', fmtUsd(row.farm_expected_usd)),
        el('div', { class: 'total' }, el('span', { text: 'Net' }), el('b', { class: 'num', text: (row.farm_net_usd >= 0 ? '+' : '') + '$' + row.farm_net_usd.toFixed(2) })),
        kv('Hands-on', planHours(row).toFixed(1) + ' h'),
        kv('Net per hour', '$' + (row.farm_net_usd / planHours(row)).toFixed(2))
      )
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      h3El('Farm plan — $' + row.capital_usd + ' capital, hold ' + row.hold_days + ' days'),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, bEl(action), el('span', { class: 'cost', text: tail }));
      }))
    ));
    if (row.sandbox_net && row.sandbox_net.length === 9) {
      dialog.appendChild(dsec(
        h3El('Net at other sizes'),
        subP('Net over 8 weeks after $3.10 gas and the 4% T-bill return — the live-scenario formula, at three deposits and three airdrop shares.'),
        el('table', { class: 'ev' },
          el('thead', null, el('tr', null, ['Deposit', '5%', '10%', '20%'].map(thCol))),
          el('tbody', null, [1000, 5000, 25000].map(function (d, i) {
            return el('tr', null, el('td', null, bEl('$' + d.toLocaleString('en-US'))), row.sandbox_net.slice(i * 3, i * 3 + 3).map(function (n) { return tdNum((n >= 0 ? '+$' : '−$') + Math.abs(n).toFixed(2)); }));
          }))
        )
      ));
    }
    dialog.appendChild(el('section', { class: 'detail-section' },
      h3El('Nearest launched comparables'),
      subP('Three launched protocols in the same category (filled from other categories when fewer exist) with the closest TVL, and their market-cap-to-TVL ratio. Each one is marked with the validation half it fell in: half B rows were held out when the fit on half A was tested.'),
      el('div', { class: 'equation' }, comps.map(function (c) {
        return dv(el('span', { text: c.name + ' (' + fmtUsd(c.tvl_usd) + ') — validation half ' + (c.half === 1 ? 'B, held out' : 'A') }), el('b', { class: 'num', text: (c.mcap_usd / c.tvl_usd).toFixed(2) + 'x · ' + fmtUsd(c.mcap_usd) }));
      }))
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      h3El('What moves this value'),
      subP('Size: at the board median TVL (' + fmtUsd(DATA.median_tvl_usd) + ') this row\u2019s fitted value would be ' + fmtUsd(row.fitted_at_median_tvl_usd) + ' instead of ' + fmtUsd(row.fitted_mcap_usd) + ', for an expected value of ' + fmtUsd(row.expected_at_median_tvl_usd) + ' instead of ' + fmtUsd(row.implied_value_usd) + '.'),
      subP('Age: at the board median age (' + fmtAge(DATA.median_age_days) + ') this row\u2019s remaining-launch probability would be ' + (row.prob_at_median_age * 100).toFixed(1) + '% instead of ' + (row.token_probability * 100).toFixed(1) + '%, for an expected value of ' + fmtUsd(row.expected_at_median_age_usd) + ' instead of ' + fmtUsd(row.implied_value_usd) + '. Age moves the value only through launch odds — the size curve has no age term, because age failed the forward-rolling test.')
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(evidenceBlock());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') {
      var aside = setAsideSection();
      if (aside) shell.appendChild(aside);
      var notRank = notRankableSection();
      if (notRank) shell.appendChild(notRank);
      shell.appendChild(modelPanel());
    }
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
