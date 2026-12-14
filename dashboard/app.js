// Token Launch Radar dashboard. Static page, no framework, no network:
// everything renders from window.RADAR, the scored board data
// snapshot. The model (lib/model.ts, "radar-ev-3") prices each pre-token
// protocol as an expected value:
//
//   implied = effective TVL x category multiple x launch probability
//             x momentum x launch window x reach
//
// The board is ranked by that expected value. The Farm Score (0-100) is a
// second lens — launch probability leads it, expected value is 20 points — because the
// biggest protocol is rarely the best farm: a $2.8B curator firm can carry
// real expected value while almost never dropping a token of its own.
'use strict';
const R = window.RADAR;
const $ = (s, el) => (el || document).querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = (n) => {
  if (n === null || n === undefined) return '—';
  const a = Math.abs(n);
  if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (a >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
  return '$' + Math.round(n);
};
const pct = (n) => (n === null || n === undefined ? '—' : (n > 0 ? '+' : '') + n.toFixed(1) + '%');
const ageText = (d) => (d === null ? 'age unknown' : d < 60 ? d + 'd old' : d < 730 ? Math.round(d / 30.4) + 'mo old' : (d / 365).toFixed(1) + 'y old');
const probClass = (p) => (p >= 0.65 ? 'hi' : p >= 0.4 ? 'md' : 'lo');
const bySlug = new Map(R.rows.map((r) => [r.slug, r]));
const best = bySlug.get(R.best_farm_slug);
const topFarm = [...R.rows].sort((a, b) => b.farm_score - a.farm_score || b.implied_value_usd - a.implied_value_usd).slice(0, 5);
const totalEv = R.rows.reduce((s, r) => s + r.implied_value_usd, 0);
const watchEv = R.rows.filter((r) => r.on_watchlist).reduce((s, r) => s + r.implied_value_usd, 0);

// ------------------------------------------------------------ state (hash)
const state = { q: '', cat: 'All', chain: 'All', scope: 'all', sort: 'rank', limit: 60, detail: null };
function readHash() {
  const h = new URLSearchParams(location.hash.replace(/^#/, ''));
  if (h.get('q')) state.q = h.get('q');
  if (h.get('cat')) state.cat = h.get('cat');
  if (h.get('chain')) state.chain = h.get('chain');
  if (h.get('scope')) state.scope = h.get('scope');
  if (h.get('sort')) state.sort = h.get('sort');
  if (h.get('detail')) state.detail = h.get('detail');
}
readHash();

// ------------------------------------------------------------------ header
function header() {
  return `<header class="top"><div class="top-inner">
    <div class="brand"><span class="mark"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><path d="M12 12 18.5 5.5"/></svg></span>
    <span class="wordmark">Token Launch Radar</span></div>
    <div class="meta">Model ${esc(R.model_version)}<br>Snapshot ${esc(R.as_of)}</div>
  </div></header>
  <div class="wrap"><div class="intro">
  <div class="eyebrow">Pre-token farm EV board</div>
  <h1>Which pre-token protocol is<br>worth <span class="glow">farming next?</span></h1>
  <p class="lede">Every protocol in the snapshot with no token yet, priced as an <b>expected value</b> — not a size contest.
  Category multiples are calibrated from this snapshot's own live-token peers, then discounted by how likely that kind of
  protocol is to ever launch, its momentum, its launch window and its reach. Click any row for the full breakdown and farm plan.</p>
  <div class="stats">
    <div class="stat"><b>${R.universe_size}</b><span>protocols scanned</span></div>
    <div class="stat"><b>${R.pre_token_size}</b><span>pre-token</span></div>
    <div class="stat"><b><em>${R.board_size}</em></b><span>on the board</span></div>
    <div class="stat"><b>${R.watchlist_size} / ${R.watchlist_size}</b><span>watchlist covered</span></div>
    <div class="stat"><b>${R.early_size}</b><span>early, below ${usd(R.floor_usd)} floor</span></div>
    <div class="stat"><b>${usd(totalEv)}</b><span>total expected value</span></div>
    <div class="stat"><b>${Math.round((watchEv / totalEv) * 100)}%</b><span>of EV on watchlist</span></div>
  </div></div>`;
}

// ------------------------------------------------------------- best farm
function whyBest(r) {
  const bits = [];
  bits.push(`<b>${esc(r.category)}</b> protocols launch at a <b>${Math.round(r.launch_prob * 100)}%</b> prior in this model`);
  bits.push(`it already holds <b>${usd(r.tvl_usd)}</b> of TVL, so a launch prices near <b>${usd(r.conditional_usd)}</b>`);
  if (r.change_7d !== null && r.change_7d > 0) bits.push(`TVL is growing (<b>${pct(r.change_7d)}</b> in 7 days)`);
  else if (r.change_7d !== null && r.change_7d > -5) bits.push(`TVL is broadly stable (<b>${pct(r.change_7d)}</b> in 7 days)`);
  bits.push(`at <b>${ageText(r.age_days)}</b> it sits inside the launch window (×${r.window_mult.toFixed(2)})`);
  if (r.chains.length >= 4) bits.push(`it runs on <b>${r.chains.length} chains</b>, so one wallet can be counted in several places`);
  return bits.join(', ') + '.';
}
function hero() {
  const r = best;
  const biggest = R.rows[0];
  return `<section class="hero">
  <div class="card best">
    <h3>▶ Farm this next</h3>
    <div class="pick">${esc(r.name)} <small>${esc(r.category)} · ${esc(r.chains.slice(0, 3).join(', '))}${r.chains.length > 3 ? ' +' + (r.chains.length - 3) + ' more' : ''}</small></div>
    <span class="score-ring">Farm Score ${r.farm_score} / 100</span>
    <span class="score-ring" style="margin-left:8px">Board rank #${r.rank}</span>
    <p class="why">Why: ${whyBest(r)} Expected value <b>${usd(r.implied_value_usd)}</b> — that is the
    ${usd(r.conditional_usd)} launch value already discounted by the chance it never happens.</p>
    <div class="kv">
      <div><b>${usd(r.implied_value_usd)}</b><span>expected value</span></div>
      <div><b>${usd(r.conditional_usd)}</b><span>value if it launches</span></div>
      <div><b>${Math.round(r.launch_prob * 100)}%</b><span>launch probability</span></div>
      <div><b>${usd(r.tvl_usd)}</b><span>TVL · ${pct(r.change_7d)} 7d</span></div>
    </div>
    <p class="note" style="margin-top:12px">Expected-value band <b>${usd(r.ev_low_usd)} – ${usd(r.ev_high_usd)}</b>
    (category peers' interquartile multiples) — the point estimate ranks, the band shows the honest spread.</p>
    <button class="btn" data-detail="${esc(r.slug)}">Open the farm plan →</button>
    <button class="btn ghost" data-goto="board">See the full board</button>
  </div>
  <div class="card">
    <h3>Top 5 by Farm Score</h3>
    <ol class="top5">${topFarm.map((x, i) => `<li data-detail="${esc(x.slug)}">
      <span class="n">${i + 1}</span><span><span class="nm">${esc(x.name)}</span><br>
      <span class="ct">${esc(x.category)} · EV ${usd(x.implied_value_usd)} · P(launch) ${Math.round(x.launch_prob * 100)}%</span></span>
      <span class="sc">${x.farm_score}</span></li>`).join('')}</ol>
    <p class="note" style="margin-top:14px"><b>Size is not farmability.</b> The largest expected value on the board is
    ${esc(biggest.name)} (${usd(biggest.implied_value_usd)}), but expected value alone mixes prize size with
    launch odds, and would send you to farm giant firms that rarely drop a token. Farm Score separates the two questions.
    The headline pick is gated to proven scale (watchlist floor) and a plausible launch (prior ≥ 55%),
    so a giant low-probability firm can never headline; the highest raw Farm Score overall is
    ${esc(topFarm[0].name)} (${topFarm[0].farm_score}, ${usd(topFarm[0].tvl_usd)} TVL) — an early gem, sized accordingly.</p>
  </div></section>`;
}

// ------------------------------------------------------------------ charts
function categoryChart() {
  const sums = new Map();
  for (const r of R.rows) sums.set(r.category || 'Other', (sums.get(r.category || 'Other') || 0) + r.implied_value_usd);
  const top = [...sums.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const max = top[0][1];
  return `<div class="card"><div class="chart-title">Expected value by category</div>
  <div class="chart-sub">Where the board's ${usd(totalEv)} of expected value sits. Curators are big but discounted hard.</div>
  ${top.map(([c, v]) => `<div class="bar-row"><span class="lbl">${esc(c)}</span>
    <span class="bar-track"><span class="bar-fill" style="display:block;width:${Math.max(2, (v / max) * 100)}%"></span></span>
    <span class="val mono">${usd(v)}</span></div>`).join('')}</div>`;
}
function scatter() {
  const W = 640, H = 300, pad = 44;
  const xs = (v) => pad + ((Math.max(-30, Math.min(30, v ?? 0)) + 30) / 60) * (W - pad - 14);
  const logs = R.rows.map((r) => Math.log10(Math.max(r.implied_value_usd, 1)));
  const lo = Math.floor(Math.min(...logs)), hi = Math.ceil(Math.max(...logs));
  const ys = (v) => H - 34 - ((Math.log10(Math.max(v, 1)) - lo) / (hi - lo)) * (H - 70);
  const col = (p) => (p >= 0.65 ? '#248a3d' : p >= 0.4 ? '#e8a33d' : '#d70015');
  const pts = R.rows.map((r) => `<circle cx="${xs(r.change_7d).toFixed(1)}" cy="${ys(r.implied_value_usd).toFixed(1)}"
    r="${(2.4 + Math.min(5, Math.log10(Math.max(r.tvl_usd, 1)) - 6)).toFixed(1)}" fill="${col(r.launch_prob)}" fill-opacity="0.75">
    <title>${esc(r.name)} — EV ${usd(r.implied_value_usd)}, ${pct(r.change_7d)} 7d, P(launch) ${Math.round(r.launch_prob * 100)}%</title></circle>`).join('');
  const labels = topFarm.slice(0, 3).map((r) => `<text x="${(xs(r.change_7d) + 9).toFixed(1)}" y="${(ys(r.implied_value_usd) + 3).toFixed(1)}" fill="#1d1d1f" font-weight="700">${esc(r.name)}</text>`).join('');
  const grid = [];
  for (let e = lo; e <= hi; e++) grid.push(`<line x1="${pad}" x2="${W - 14}" y1="${ys(10 ** e)}" y2="${ys(10 ** e)}" stroke="rgba(0,0,0,.08)"/>
    <text x="${pad - 6}" y="${ys(10 ** e) + 3}" text-anchor="end">${usd(10 ** e)}</text>`);
  return `<div class="card"><div class="chart-title">Momentum vs expected value</div>
  <div class="chart-sub">Each dot is a board protocol; size is TVL, colour is launch probability. Top-right and green is the sweet spot.</div>
  <svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Scatter of 7-day TVL change against expected value">
  ${grid.join('')}<line x1="${xs(0)}" x2="${xs(0)}" y1="18" y2="${H - 34}" stroke="rgba(0,0,0,.28)" stroke-dasharray="4 4"/>
  ${pts}${labels}
  <text x="${xs(-30)}" y="${H - 12}">-30% TVL / 7d</text><text x="${xs(0)}" y="${H - 12}" text-anchor="middle">0%</text>
  <text x="${xs(30)}" y="${H - 12}" text-anchor="end">+30%</text></svg>
  <div class="legend"><span><span class="dot" style="background:#248a3d"></span>P(launch) ≥ 65%</span>
  <span><span class="dot" style="background:#e8a33d"></span>40–64%</span>
  <span><span class="dot" style="background:#d70015"></span>&lt; 40% — big but unlikely</span></div></div>`;
}

// ------------------------------------------------------------------- board
const categories = ['All', ...new Set(R.rows.map((r) => r.category || 'Other'))].sort((a, b) => (a === 'All' ? -1 : b === 'All' ? 1 : a.localeCompare(b)));
const chains = ['All', ...new Set(R.rows.flatMap((r) => r.chains))].sort((a, b) => (a === 'All' ? -1 : b === 'All' ? 1 : a.localeCompare(b)));
function filtered() {
  let rows = R.rows.filter((r) =>
    (state.scope === 'all' || (state.scope === 'watchlist' ? r.on_watchlist : !r.on_watchlist))
    && (state.cat === 'All' || (r.category || 'Other') === state.cat)
    && (state.chain === 'All' || r.chains.includes(state.chain))
    && (state.q === '' || (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().includes(state.q.toLowerCase())));
  const key = {
    rank: (a, b) => a.rank - b.rank,
    farm_score: (a, b) => b.farm_score - a.farm_score || a.rank - b.rank,
    tvl: (a, b) => b.tvl_usd - a.tvl_usd,
    momentum: (a, b) => (b.change_7d ?? -999) - (a.change_7d ?? -999),
    prob: (a, b) => b.launch_prob - a.launch_prob || a.rank - b.rank,
  }[state.sort] || ((a, b) => a.rank - b.rank);
  return rows.sort(key);
}
function boardSection() {
  return `<h2 class="section" id="board">The board</h2>
  <p class="sub">Ranked by expected value. <span class="badge watch">WATCHLIST</span> rows are the ${R.watchlist_size} protocols at or above the
  ${usd(R.floor_usd)} floor; <span class="badge early">EARLY</span> rows are clean pre-token protocols below it — the floor is where the
  house stopped reading, not where opportunity stops. Sort by Farm Score to see what to farm first.</p>
  <div class="controls">
    <input type="search" id="q" placeholder="Search protocol, category, slug…" value="${esc(state.q)}" aria-label="Search">
    <select id="cat" aria-label="Category">${categories.map((c) => `<option ${c === state.cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    <select id="chain" aria-label="Chain">${chains.map((c) => `<option ${c === state.chain ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    <div class="seg" role="group" aria-label="Scope">
      ${[['all', 'All'], ['watchlist', 'Watchlist'], ['early', 'Early']].map(([v, l]) =>
        `<button data-scope="${v}" class="${state.scope === v ? 'on' : ''}">${l}</button>`).join('')}
    </div>
    <select id="sort" aria-label="Sort">
      ${[['rank', 'Sort: expected value'], ['farm_score', 'Sort: farm score'], ['tvl', 'Sort: TVL'], ['momentum', 'Sort: momentum'], ['prob', 'Sort: launch probability']]
        .map(([v, l]) => `<option value="${v}" ${state.sort === v ? 'selected' : ''}>${l}</option>`).join('')}
    </select>
    <span class="count" id="count"></span>
  </div>
  <div class="table-card"><table><thead><tr>
    <th>#</th><th>Protocol</th><th>Farm score</th><th>Expected value</th><th>If it launches</th>
    <th>TVL</th><th>7d</th><th>P(launch)</th><th>Age · window</th><th>Confidence</th>
  </tr></thead><tbody id="tbody"></tbody></table></div>
  <button class="btn ghost more" id="more">Show more</button>`;
}
function rowHtml(r) {
  return `<tr data-detail="${esc(r.slug)}" class="${r.rank <= 3 ? 'top3' : ''}">
  <td class="rank mono">${r.rank}</td>
  <td><span class="pname">${esc(r.name)}</span>${r.on_watchlist ? '<span class="badge watch">WATCHLIST</span>' : '<span class="badge early">EARLY</span>'}
    <div class="pmeta">${esc(r.category || 'Other')} · ${esc(r.chains.slice(0, 4).join(', '))}${r.chains.length > 4 ? ' +' + (r.chains.length - 4) : ''}</div></td>
  <td><span class="scorebar"><b>${r.farm_score}</b><span class="track"><span class="fill" style="display:block;width:${r.farm_score}%"></span></span></span></td>
  <td class="mono"><b>${usd(r.implied_value_usd)}</b></td>
  <td class="mono dim">${usd(r.conditional_usd)}</td>
  <td class="mono">${usd(r.tvl_usd)}</td>
  <td class="mono ${r.change_7d === null ? 'dim' : r.change_7d >= 0 ? 'pos' : 'neg'}">${pct(r.change_7d)}</td>
  <td><span class="prob ${probClass(r.launch_prob)}">${Math.round(r.launch_prob * 100)}%</span></td>
  <td class="dim">${ageText(r.age_days)} · ×${r.window_mult.toFixed(2)}</td>
  <td class="dim">${esc(r.confidence)}</td></tr>`;
}
function renderRows() {
  const rows = filtered();
  $('#tbody').innerHTML = rows.slice(0, state.limit).map(rowHtml).join('')
    || '<tr><td colspan="10" style="padding:26px" class="dim">No protocol matches those filters. Loosen the search or pick another category.</td></tr>';
  $('#count').textContent = `Showing ${Math.min(state.limit, rows.length)} of ${rows.length} protocols`;
  $('#more').style.display = rows.length > state.limit ? 'block' : 'none';
  bindDetail();
}

// ------------------------------------------------------------------ detail
function verdict(r) {
  if (r.farm_score >= 70) return ['Farm it now.', 'High expected value and a category that actually launches. Follow the plan below and hold through at least one snapshot cycle.'];
  if (r.launch_prob < 0.4 && r.implied_value_usd > 5e6) return ['Big, but probably never drops.', `The expected value is real, yet ${esc(r.category || 'this category')} protocols launch only about ${Math.round(r.launch_prob * 100)}% of the time. Farm only with capital happy to earn the base yield.`];
  if (r.change_7d !== null && r.change_7d <= -10) return ['Wait for the outflow to stop.', `TVL fell ${Math.abs(r.change_7d).toFixed(1)}% in 7 days. A shrinking protocol traps capital; re-check in two weeks before committing.`];
  if (r.farm_score >= 55) return ['Worth a position.', 'A reasonable farm: decent expected value, plausible launch, no red flag in the snapshot. Size it by the plan below.'];
  return ['Watch, do not chase.', 'Expected value or launch probability is too thin today. Keep it on the radar and revisit if TVL or momentum inflects.'];
}
function bdRow(label, frac, value, warn) {
  return `<div class="bd-row"><span class="lbl">${label}</span>
  <span class="bd-track"><span class="bd-fill ${warn ? 'warn' : ''}" style="display:block;width:${Math.max(2, Math.min(100, frac * 100))}%"></span></span>
  <span class="val mono">${value}</span></div>`;
}
function openDetail(slug) {
  const r = bySlug.get(slug);
  if (!r) return;
  state.detail = slug;
  const [vTitle, vBody] = verdict(r);
  const peers = R.live.filter((l) => l.category === r.category).slice(0, 4);
  const html = `<div class="overlay" id="overlay"></div>
  <aside class="drawer" role="dialog" aria-label="${esc(r.name)} detail">
    <button class="close" id="close" aria-label="Close">✕</button>
    <div class="eyebrow">Rank #${r.rank} · ${r.on_watchlist ? 'Watchlist' : 'Early radar'} · ${esc(r.category || 'Other')}</div>
    <h2>${esc(r.name)}</h2>
    <p class="dim" style="margin:2px 0">${esc(r.chains.join(', ') || 'chain not listed')} · listed ${esc(r.listed_at || 'date unknown')} (${ageText(r.age_days)})</p>
    <span class="score-ring">Farm Score ${r.farm_score} / 100</span>
    <div class="verdict ${r.farm_score >= 55 ? '' : 'warn'}"><b>${vTitle}</b> ${vBody}</div>
    <div class="kv" style="grid-template-columns:repeat(2,1fr)">
      <div><b>${usd(r.implied_value_usd)}</b><span>expected value (board rank #${r.rank})</span></div>
      <div><b>${usd(r.conditional_usd)}</b><span>value if it launches</span></div>
      <div><b>${usd(r.tvl_usd)}</b><span>TVL · ${pct(r.change_7d)} in 7 days</span></div>
      <div><b>${Math.round(r.launch_prob * 100)}%</b><span>launch probability · ${esc(r.confidence)} confidence</span></div>
    </div>
    <h3 style="margin-top:22px">How the price is built</h3>
    <div class="breakdown">
      ${bdRow('Category multiple (live peers)', r.multiple / 1.0, '×' + r.multiple.toFixed(2))}
      ${bdRow('Launch probability', r.launch_prob, Math.round(r.launch_prob * 100) + '%', r.launch_prob < 0.4)}
      ${bdRow('Momentum (7d, bounded)', (r.momentum_mult - 0.7) / 0.6, '×' + r.momentum_mult.toFixed(2), r.momentum_mult < 0.9)}
      ${bdRow('Launch window (age)', r.window_mult, '×' + r.window_mult.toFixed(2))}
      ${bdRow('Reach (' + r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + ')', (r.reach_mult - 1) / 0.2, '×' + r.reach_mult.toFixed(2))}
    </div>
    <p class="note">Effective TVL is sub-linear (TVL<sup>0.6</sup>, exponent picked by leave-one-out pricing of the
    live peers): mcap/TVL compresses as TVL grows, so a $2.8B protocol is not priced as twenty $140M ones.
    Expected-value band <b>${usd(r.ev_low_usd)} – ${usd(r.ev_high_usd)}</b> at the category peers' quartile multiples.</p>
    ${r.flags && r.flags.length ? `<h3 style="margin-top:22px">Risk flags</h3>
    <ul class="flags">${r.flags.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
    <h3 style="margin-top:22px">Farm plan</h3>
    <ol class="steps">${r.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
    ${peers.length ? `<h3 style="margin-top:22px">Live ${esc(r.category)} peers (already launched)</h3>
    <table class="mini"><thead><tr><th>Protocol</th><th>TVL</th><th>Market cap</th><th>mcap/TVL</th></tr></thead>
    <tbody>${peers.map((l) => `<tr><td>${esc(l.name)}</td><td class="mono">${usd(l.tvl_usd)}</td>
      <td class="mono">${usd(l.mcap_usd)}</td><td class="mono">${l.ratio === null ? '—' : l.ratio.toFixed(2) + '×'}</td></tr>`).join('')}</tbody></table>` : ''}
    <p class="note" style="margin-top:18px">Snapshot ${esc(R.as_of)}. This is a model, not financial advice:
    a launch may never happen, and any position can lose value.</p>
  </aside>`;
  const host = document.createElement('div');
  host.id = 'detail-host';
  host.innerHTML = html;
  document.body.appendChild(host);
  const close = () => { host.remove(); state.detail = null; };
  $('#close', host).addEventListener('click', close);
  $('#overlay', host).addEventListener('click', close);
  document.addEventListener('keydown', function escKey(e) {
    if (e.key === 'Escape') { close(); document.removeEventListener('keydown', escKey); }
  });
}
function bindDetail() {
  document.querySelectorAll('[data-detail]').forEach((el) => {
    if (el.dataset.bound) return;
    el.dataset.bound = '1';
    el.addEventListener('click', () => openDetail(el.dataset.detail));
  });
}

// -------------------------------------------------------------- methodology
function methodology() {
  const cal = R.calibration;
  const priors = Object.entries(R.launch_prior).sort((a, b) => b[1] - a[1]);
  return `<h2 class="section">Methodology — read the model, not just the ranking</h2>
  <p class="sub">No protocol name is special-cased. The same function scores every row, and every constant below is the one the code runs.</p>
  <section class="method">
  <div class="card">
    <h3>The formula</h3>
    <div class="formula">implied (expected value) =
    <span class="hl">effective TVL</span>        $100M × (TVL / $100M)^0.6
  × <span class="hl">category multiple</span>    live-peer mcap/TVL, shrunk
  × <span class="hl">launch probability</span>   category prior, table →
  × <span class="hl">momentum</span>             1 + 0.30·tanh(change_7d / 20)
  × <span class="hl">launch window</span>        inverted-U in age
  × <span class="hl">reach</span>                1 + 0.05·log2(chains, ≤16)

<span class="cm">value if it launches = implied / launch probability
farm score = 20·EV percentile + 35·P(launch) + 15·momentum
           + 10·window + 10·reach + 10·uncrowded   (0–100)</span></div>
    <p class="note" style="margin-top:14px"><b>Why sub-linear TVL, and why 0.6?</b> Among the ${cal.peer_count} live peers used for calibration,
    mcap/TVL compresses hard at scale. The exponent is not asserted: leave-one-out pricing of those peers
    (each priced from the others) gives a median log error of <b>${cal.validation.median_abs_log_error.toFixed(2)}</b>
    (typical miss ×${Math.exp(cal.validation.median_abs_log_error).toFixed(1)}, ${Math.round(cal.validation.within_2x * 100)}% within 2×),
    against <b>${cal.validation.baseline_median_abs_log_error.toFixed(2)}</b> for the naive baseline of linear TVL × one global
    multiple (${Math.round(cal.validation.baseline_within_2x * 100)}% within 2×). Pricing TVL linearly would hand the board to whoever is merely largest,
    and price them worse. The remaining spread is real, which is why every row carries an expected-value band
    from its category peers' interquartile multiples instead of pretending to a precise number.</p>
    <p class="note"><b>Why bounded momentum?</b> One early row prints +4,448% in 7 days (a relisting artefact).
    tanh caps any week, real or artefactual, at ±30% of price.</p>
    <p class="note"><b>Why an inverted-U window?</b> Under a year old is unproven (×0.72 rising to ×1.00);
    tokenless after 3–5 years usually means the token was never coming (decaying to ×0.78).</p>
    <p class="note"><b>Who is excluded?</b> Wrapped, staked, bridged and versioned products of tokens that already
    trade, plus CEXs — their "launch" already happened under another name. Everything else pre-token below the
    ${usd(R.floor_usd)} floor joins as an early row, so the board reads past the watchlist instead of stopping at it.</p>
  </div>
  <div class="card">
    <h3>Calibration from this snapshot's live peers</h3>
    <p class="note">${cal.peer_count} live-token protocols with ≥ $25M TVL (product categories excluded).
    Ratios to effective TVL winsorised to [0.01, 2.0]; each category median shrunk toward the global median
    <b>${cal.global_multiple.toFixed(2)}×</b> in log space (strength 8), so one loud peer cannot set a price.</p>
    <table class="mini"><thead><tr><th>Category</th><th>Peers</th><th>Median mcap/TVL</th><th>Multiple used</th></tr></thead>
    <tbody>${cal.categories.slice(0, 10).map((c) => `<tr><td>${esc(c.category)}</td><td>${c.peers}</td>
      <td class="mono">${c.median_ratio.toFixed(2)}×</td><td class="mono"><b>${c.multiple.toFixed(2)}×</b></td></tr>`).join('')}</tbody></table>
    <h3 style="margin-top:20px">Launch-probability priors</h3>
    <table class="mini"><tbody>${priors.slice(0, 8).map(([c, p]) => `<tr><td>${esc(c)}</td>
      <td><span class="prob ${probClass(p)}">${Math.round(p * 100)}%</span></td></tr>`).join('')}
      <tr><td class="dim">… Risk Curators (firms, not protocols)</td>
      <td><span class="prob lo">${Math.round((R.launch_prior['Risk Curators'] || 0) * 100)}%</span></td></tr></tbody></table>
    <p class="note" style="margin-top:12px">User-facing protocols that need governance or liquidity incentives launch as a
    matter of course. Curator and allocator firms sell a service to other protocols; RWA and CeDeFi issuers answer to
    regulators and equity holders first. That single distinction is most of what a naive TVL ranking gets wrong.</p>
  </div></section>
  <div class="card live-card">
    <h3>Live-token reference — what launched protocols actually trade at</h3>
    <div style="overflow:auto"><table class="mini"><thead><tr><th>Protocol</th><th>Category</th><th>TVL</th><th>Market cap</th><th>mcap/TVL</th><th>7d</th></tr></thead>
    <tbody>${R.live.slice(0, 10).map((l) => `<tr><td><b>${esc(l.name)}</b></td><td class="dim">${esc(l.category || '—')}</td>
      <td class="mono">${usd(l.tvl_usd)}</td><td class="mono">${usd(l.mcap_usd)}</td>
      <td class="mono">${l.ratio === null ? '—' : l.ratio.toFixed(2) + '×'}</td>
      <td class="mono ${l.change_7d === null ? 'dim' : l.change_7d >= 0 ? 'pos' : 'neg'}">${pct(l.change_7d)}</td></tr>`).join('')}</tbody></table></div>
    <p class="note" style="margin-top:10px">These already launched, so the market — not the model — prices them. They are the
    calibration set, kept apart from the ranked board and never mixed into it.</p>
  </div>`;
}

// -------------------------------------------------------------------- main
function render() {
  $('#app').innerHTML = `${header()}${hero()}
    <section class="charts">${categoryChart()}${scatter()}</section>
    ${boardSection()}${methodology()}
    <footer>Source: ${esc(R.source)} · Snapshot date ${esc(R.as_of)} · Model ${esc(R.model_version)} ·
    Board: ${R.board_size} rows (${R.watchlist_size} watchlist + ${R.early_size} early) ·
    A model, not financial advice. Verify any protocol on its own site before depositing, and never pay to claim an airdrop.</footer></div>`;
  $('#app').setAttribute('aria-busy', 'false');
  renderRows();
  bindDetail();
  $('#q').addEventListener('input', (e) => { state.q = e.target.value; state.limit = 60; renderRows(); });
  $('#cat').addEventListener('change', (e) => { state.cat = e.target.value; state.limit = 60; renderRows(); });
  $('#chain').addEventListener('change', (e) => { state.chain = e.target.value; state.limit = 60; renderRows(); });
  $('#sort').addEventListener('change', (e) => { state.sort = e.target.value; renderRows(); });
  document.querySelectorAll('[data-scope]').forEach((b) => b.addEventListener('click', () => {
    state.scope = b.dataset.scope; state.limit = 60;
    document.querySelectorAll('[data-scope]').forEach((x) => x.classList.toggle('on', x === b));
    renderRows();
  }));
  $('#more').addEventListener('click', () => { state.limit += 80; renderRows(); });
  document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => {
    document.getElementById(b.dataset.goto)?.scrollIntoView({ behavior: 'smooth' });
  }));
  if (state.detail) openDetail(state.detail);
  // A shared link that carries a filter lands on the board, not the hero.
  else if (state.cat !== 'All' || state.q || state.scope !== 'all' || state.sort !== 'rank') {
    document.body.classList.add('board-first');
  }
}
render();
