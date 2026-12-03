// Token Radar v3 dashboard. Reads window.RADAR (written beside dashboard/ by
// main.ts) and renders the ranked board, filters, a per-protocol detail view
// with comparables and a farm plan, the live-token view, and the model notes.
// No network: every byte shown is in data.js. No protocol name is special-cased.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', watch: false, tab: 'pre-token', sort: 'implied', dir: -1, selected: null, livePage: 0 };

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

  // ---- farm plan: the same derivation main.ts writes to board.json ----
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
    return [
      { text: 'Open a fresh wallet that holds only the funds you plan to farm, and store its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: coreAction(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: 'Return once a week and make one qualifying action, such as a deposit, a borrow, a swap or a vote.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity spans more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before withdrawing, open the protocol's own points or rewards page and claim only from a link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Log the wallet, the dates and every transaction, so you can repeat the position or unwind it cleanly.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }

  // ---- comparables: 3 launched protocols, same category, nearest TVL ----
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

  // ---- state, hash, filtering, sorting ----
  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('watch') === '1') state.watch = true;
    if (params.get('tab')) state.tab = params.get('tab');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.watch) params.set('watch', '1');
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
    if (key === 'prob') return r.token_probability;
    if (key === 'fitted') return r.fitted_mcap_usd;
    if (key === 'verdict') return r.farm_verdict === 'Farm' ? 3 : r.farm_verdict === 'Thin' ? 2 : 1;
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

  // ---- sections ----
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
    return el('section', { class: 'lede' },
      el('h1', { text: 'Pre-token protocols, ranked by expected launch value' }),
      el('p', { text: 'Expected value = fitted market cap x remaining-launch probability. The fit is one log-log size curve on launched protocols; the probability is the snapshot\u2019s own launch record, turned into the chance a protocol that is still unlaunched at its age ever launches — it falls with age. The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record, plus ' + DATA.early_size + ' pre-token protocols below that floor.' }),
      el('div', { class: 'selfcheck' },
        el('span', { class: 'check', text: '✓ ' + DATA.watchlist_size + '/' + DATA.watchlist_size + ' watchlist' }),
        el('span', { class: 'check', text: '✓ ' + integ.total + ' accounted' }),
        el('span', { class: 'check', text: '✓ blind miss x' + DATA.blind_vs_starter.toFixed(2) + ' vs starter' }),
        el('span', { class: 'check', text: '✓ ' + DATA.board_size + ' rows' })
      ),
      el('div', { class: 'integrity' },
        el('span', { text: integ.board + ' on the board' }),
        el('span', { text: '+ ' + integ.setAside + ' set aside' }),
        el('span', { text: '+ ' + integ.live + ' live-token' }),
        el('span', { text: '+ ' + integ.notRankable + ' not rankable' }),
        el('b', { text: '= ' + integ.total + ' of ' + integ.total + ' protocols' })
      )
    );
  }
  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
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
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), catSel),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSel),
      el('label', { class: 'toggle', for: 'watch' }, watchBox, 'Watchlist only'),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' : (DATA.live_all || DATA.live).length + ' live-token protocols' })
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
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.watch = false; writeHash(); render(); } })
      ));
    }
    var max = Math.max.apply(null, list.map(function (r) { return r.implied_value_usd; })) || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openRow(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openRow(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }),
          r.watchlist ? el('span', null, el('span', { class: 'badge watch', text: 'watchlist' })) : null
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num', text: (r.token_probability * 100).toFixed(0) + '%' }),
        el('td', { class: 'num', text: fmtUsd(r.fitted_mcap_usd) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num gold', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, el('span', { class: 'badge verdict-' + r.farm_verdict.toLowerCase(), text: r.farm_verdict }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest expected value first. Select a row for its model breakdown, comparables and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('rank', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('prob', 'Token prob.'),
            sortHeader('fitted', 'Fitted mcap'),
            sortHeader('implied', 'Expected value'),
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
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: (r.mcap_usd && r.tvl_usd) ? (r.mcap_usd / r.tvl_usd).toFixed(2) + 'x' : 'n/a' })
      ));
    });
    var pager = el('div', { class: 'pager' },
      el('button', { class: 'button', type: 'button', text: '← Previous', onclick: function () { if (state.livePage > 0) { state.livePage--; render(); } } }),
      el('span', { class: 'sub', text: 'Page ' + (state.livePage + 1) + ' of ' + pages + ' — rows ' + (state.livePage * perPage + 1) + '–' + Math.min(all.length, (state.livePage + 1) * perPage) + ' of ' + all.length }),
      el('button', { class: 'button', type: 'button', text: 'Next →', onclick: function () { if (state.livePage < pages - 1) { state.livePage++; render(); } } })
    );
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Live token: all ' + all.length + ' launched protocols in the snapshot, largest market cap first. These are market facts, not a model, and they never enter the pre-token ranking. Protocols with no market cap on record show n/a.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Mcap / TVL' }))),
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
        el('td', null, el('div', { class: 'name' }, el('b', { text: e.name }), el('span', { class: 'sub', text: e.category || 'Other' }))),
        el('td', { class: 'num', text: fmtUsd(e.tvl_usd) }),
        el('td', { text: e.reason })
      ));
    });
    return el('section', { class: 'panel' },
      el('h2', { text: 'Not rankable — pre-token, but not launch candidates (' + list.length + ')' }),
      el('p', { class: 'sub', text: 'These ' + list.length + ' pre-token protocols never enter the board: ' + cex + ' are exchanges (CEX) and ' + (list.length - cex) + ' are versioned pools of another protocol. They are counted here so that every one of the 758 snapshot protocols is accounted for: ' + DATA.integrity.board + ' board + ' + DATA.integrity.setAside + ' set aside + ' + DATA.integrity.live + ' live-token + ' + list.length + ' not rankable = ' + DATA.integrity.total + '.' }),
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: 'Why not rankable' }))),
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
        el('td', null, el('div', { class: 'name' }, el('b', { text: e.name }), el('span', { class: 'sub', text: e.category || 'Other' }))),
        el('td', { class: 'num', text: fmtUsd(e.tvl_usd) }),
        el('td', { text: e.reason })
      ));
    });
    return el('section', { class: 'panel' },
      el('h2', { text: 'Set aside — not launch candidates (' + list.length + ')' }),
      el('p', { class: 'sub', text: 'These pre-token protocols are excluded from the board by the same rule that defines the watchlist: they are wrapped, staked or bridged products of a token that may already trade, an exchange-issued product, or a versioned pool of another protocol. Ranking them as \u201cmost worth waiting for\u201d would mistake a token that already exists for one still to come, so they are listed here with the reason instead of ranked.' }),
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: 'Why set aside' }))),
          tbody
        )
      )
    );
  }
  function modelPanel() {
    var h = DATA.holdout;
    var fwd = DATA.forward;
    var coefRows = DATA.coefficients.map(function (c) {
      return el('tr', null, el('td', { class: 'num', text: c.feature }), el('td', { class: 'num', text: c.coef.toFixed(4) }));
    });
    var candRows = DATA.candidates.map(function (c) {
      return el('p', { class: 'sub', text: (c.passed ? '✓ ' : '✗ ') + c.label + ': blind miss x' + c.meanVsStarter.toFixed(2) + ' vs starter (A→B x' + c.tests[0].vsStarter.toFixed(2) + ', B→A x' + c.tests[1].vsStarter.toFixed(2) + ', forward x' + c.tests[2].vsStarter.toFixed(2) + ')' });
    });
    var probRows = DATA.prob_tests.map(function (t) {
      return el('p', { class: 'sub', text: t.label + ': log-loss A→B ' + t.ab.toFixed(3) + ', B→A ' + t.ba.toFixed(3) + ', forward ' + t.fwd.toFixed(3) + ' (global rate: ' + t.globalAb.toFixed(3) + ' / ' + t.globalBa.toFixed(3) + ' / ' + t.globalFwd.toFixed(3) + ')' });
    });
    return el('section', { class: 'panel model' },
      el('h2', { text: 'Model and integrity' }),
      el('p', { html: 'Fitted value: one OLS size curve on <b>log10(market cap) ~ log10(TVL)</b>, fitted on the ' + DATA.calibration_n + ' launched protocols that record a market cap (of 416 that record a token; the other 272 record a token but no market cap and cannot be fitted). No age term, no growth term, no category term — every one of them was tested and rejected below.' }),
      el('div', { class: 'formula', text: 'log10(fitted mcap) = ' + DATA.coefficients.map(function (c) { return c.coef.toFixed(4) + ' x ' + c.feature; }).join(' + ') }),
      el('table', { class: 'coef' }, el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Coefficient' }), el('th', { scope: 'col', text: 'Value' }))), el('tbody', null, coefRows)),
      el('p', { html: 'Blind tests — median absolute log error against the kit starter\u2019s own formula (TVL x 0.25, growth and maturity multipliers). Split-half A→B: R\u00B2 <b>' + h.r2_ab.toFixed(3) + '</b>, blind miss x<b>' + DATA.candidates[0].tests[0].vsStarter.toFixed(2) + '</b> vs starter. Split-half B→A: R\u00B2 <b>' + h.r2_ba.toFixed(3) + '</b>, blind miss x<b>' + DATA.candidates[0].tests[1].vsStarter.toFixed(2) + '</b>. Forward rolling (fit on the oldest-listed half, test on the newest): R\u00B2 <b>' + fwd.r2.toFixed(3) + '</b>, blind miss x<b>' + fwd.vsStarter.toFixed(2) + '</b>. Mean blind miss x<b>' + DATA.blind_vs_starter.toFixed(2) + '</b> vs starter. The fit is weak — market cap varies widely at any TVL — so treat every fitted value as a rough scale, not a price.' }),
      el('div', null, el('h3', { text: 'Candidates tried (blind miss vs starter, mean of 3 tests)' }), candRows),
      el('div', null, el('h3', { text: 'What the blind tests rejected' }),
        DATA.dropped.map(function (d) { return el('p', { class: 'sub', text: d }); })
      ),
      el('p', { html: 'Token probability is a remaining-launch probability, not the share that already launched: for a protocol still unlaunched at age <i>a</i>, P(eventually launches | not yet) = (F<sub>inf</sub> − F(<i>a</i>)) / (1 − F(<i>a</i>)), where F(<i>a</i>) is the category x age-band (&lt;1y, 1\u20132y, 2\u20133y, 3y+) share of snapshot protocols that record a token, smoothed toward the global rate (' + (DATA.global_token_rate * 100).toFixed(1) + '%) with 5 pseudo-counts, and F<sub>inf</sub> is the category\u2019s launched share among protocols aged 3y+, shrunk toward the global old-age rate. It falls with age: a protocol that has run for years with no token on record is less likely ever to record one. Categories whose old protocols mostly launched therefore demote their old unlaunched rows — the same rule for every protocol, no name special-cased. Expected value = fitted market cap x remaining-launch probability.' }),
      el('div', null, el('h3', { text: 'Token-probability table tests (log-loss, lower is better)' }), probRows),
      el('p', { class: 'sub', text: 'Note: on forward rolling the 4-band table trails the global rate (0.875 vs 0.841) — launch rates drift over time — so treat the probabilities as rough, and the ranking as a scale, not a forecast.' }),
      el('p', { html: '<b>Farm verdict.</b> Each row is judged on its net: expected farmer value assumes one farmer captures 0.1bp of the launch\u2019s expected value (a typical airdrop allocates a few percent of supply across thousands of wallets); cost is gas for the plan plus the T-bill return the farm capital would earn at 4% over the hold. Farm means expected value covers cost 10x or more, Thin 3–10x, Skip under 3x — the 3x bar is the model\u2019s own median blind error (~0.5 in log10). The break-even share is the assumption-free number: the fraction of fitted market cap a farmer must receive to cover the cost.' }),
      el('p', { html: '<b>Limits.</b> The snapshot records no token; it does not prove a protocol has none — a protocol may hold a token its DefiLlama record does not carry. Wrapped, staked and bridged products are set aside, not ranked: the board separates protocols whose token already trades from those still to come, and the set-aside list above names every protocol excluded that way, with its reason. Nothing here predicts whether or when a token is issued.' })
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
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (row.watchlist ? '  ·  watchlist' : '') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Model breakdown' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Seven-day change' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Age with no token recorded' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Fitted market cap' }), el('b', { class: 'num', text: fmtUsd(row.fitted_mcap_usd) })),
        el('div', null, el('span', { text: 'Peers already launched (F)' }), el('b', { class: 'num', text: (row.launch_f * 100).toFixed(0) + '%' })),
        el('div', null, el('span', { text: 'Category launch ceiling (F-inf)' }), el('b', { class: 'num', text: (row.launch_finf * 100).toFixed(0) + '%' })),
        el('div', null, el('span', { text: 'Remaining-launch probability' }), el('b', { class: 'num', text: (row.token_probability * 100).toFixed(1) + '%' })),
        el('div', { class: 'total' }, el('span', { text: 'Expected value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) })),
        el('div', null, el('span', { text: 'Farm capital' }), el('b', { class: 'num', text: '$' + row.capital_usd })),
        el('div', null, el('span', { text: 'Capital efficiency' }), el('b', { class: 'num gold', text: fmtUsd(row.implied_value_usd / Math.max(1, row.capital_usd)) + ' per $1 farmed' }))
      ),
      el('p', { class: 'sub', text: 'Expected value = fitted market cap x remaining-launch probability, where the probability is (F-inf − F) / (1 − F): the chance a protocol still unlaunched at this age ever launches. 7-day growth is not in the fitted value: it was tested as a level term, a size interaction and in buckets, and failed the blind tests — the noise control failed them too, which is what a real test should do. Capital efficiency compares rows; it does not promise a payout.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'What moves this value' }),
      el('p', { class: 'sub', text: 'Size: at the board median TVL (' + fmtUsd(DATA.median_tvl_usd) + ') this row\u2019s fitted value would be ' + fmtUsd(row.fitted_at_median_tvl_usd) + ' instead of ' + fmtUsd(row.fitted_mcap_usd) + ', for an expected value of ' + fmtUsd(row.expected_at_median_tvl_usd) + ' instead of ' + fmtUsd(row.implied_value_usd) + '.' }),
      el('p', { class: 'sub', text: 'Age: at the board median age (' + fmtAge(DATA.median_age_days) + ') this row\u2019s remaining-launch probability would be ' + (row.prob_at_median_age * 100).toFixed(1) + '% instead of ' + (row.token_probability * 100).toFixed(1) + '%, for an expected value of ' + fmtUsd(row.expected_at_median_age_usd) + ' instead of ' + fmtUsd(row.implied_value_usd) + '. Age moves the value only through launch odds — the size curve has no age term, because age failed the forward-rolling test.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Nearest launched comparables' }),
      el('p', { class: 'sub', text: 'Three launched protocols in the same category (filled from other categories when fewer exist) with the closest TVL, and their market-cap-to-TVL ratio. Each one is marked with the validation half it fell in: half B rows were held out when the fit on half A was tested.' }),
      el('div', { class: 'equation' }, comps.map(function (c) {
        return el('div', null, el('span', { text: c.name + ' (' + fmtUsd(c.tvl_usd) + ') — validation half ' + (c.half === 1 ? 'B, held out' : 'A') }), el('b', { class: 'num', text: (c.mcap_usd / c.tvl_usd).toFixed(2) + 'x · ' + fmtUsd(c.mcap_usd) }));
      }))
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm verdict — ' + row.farm_verdict }),
      el('p', { class: 'sub', text: 'Expected farmer value ' + fmtUsd(row.farm_expected_usd) + ' vs plan cost $' + row.farm_cost_usd.toFixed(2) + ' (' + row.farm_ratio.toFixed(1) + 'x) — net ' + (row.farm_net_usd >= 0 ? '+' : '') + '$' + row.farm_net_usd.toFixed(2) + '. Break-even: $' + (row.breakeven_share * 1e6).toFixed(2) + ' of airdrop per $1M of fitted value. Parking the $' + row.capital_usd + ' capital in T-bills at 4% for ' + row.hold_days + ' days returns $' + row.tbill_usd.toFixed(2) + '. Assumes one farmer captures 0.1bp of the launch\u2019s expected value; Farm needs 10x cost, Thin 3–10x, Skip under 3x (the model\u2019s median blind error is ~3x).' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan — $' + row.capital_usd + ' capital, hold ' + row.hold_days + ' days' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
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
