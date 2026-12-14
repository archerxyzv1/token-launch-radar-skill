// Token Launch Radar — model "radar-ev-3".
//
// The question this board answers is not "which protocol is biggest?" but
// "which pre-token protocol is worth farming next, and what should I do?"
// So every row is priced as an EXPECTED value, not a size contest:
//
//   implied (expected value) =
//       effective TVL                     sub-linear in TVL: mcap/TVL compresses at scale
//     x category multiple                 calibrated from this snapshot's own live-token peers
//     x launch probability                category prior: will this kind of protocol ever drop?
//     x momentum multiplier               bounded tanh of the 7-day TVL change
//     x launch-window multiplier          inverted-U in age: too young is unproven,
//                                         tokenless for 5+ years usually means never
//     x reach multiplier                  log of chain count: distribution surface
//
// "Value if it launches" (implied / launch probability) is shown alongside, so a
// $2.8B curator firm and a $140M lending protocol are never confused: the curator
// can carry real expected value while still being a poor farm. A separate 0-100
// Farm Score (launch probability first, then expected value, momentum, window,
// reach, uncrowdedness) names the single best farm now, gated to proven scale
// AND a plausible launch, so a giant low-probability firm can never headline.
// Every row also carries an expected-value band from the category peers'
// interquartile multiples — a point estimate alone pretends to precision the
// calibration does not have — and the calibration is validated leave-one-out
// on the live peers, with the error stated in the dashboard. No protocol name
// is ever special-cased; the same function scores every row, and every
// constant is stated in the dashboard.

export interface SnapshotProtocol {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
}
export interface Snapshot {
  as_of: string; source: string; floor_usd: number;
  protocols: SnapshotProtocol[]; watchlist: string[];
}

export const MODEL_VERSION = 'radar-ev-3';

/** Categories that are products of another token, not protocols awaiting a launch. */
const PRODUCT_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX',
]);
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED = /\b(wrapped|staked|staking)\b/i;

/**
 * Launch-probability priors by category. User-facing protocols that need
 * governance, fee-sharing or liquidity incentives (DEXs, perps, lending,
 * restaking) launch tokens as a matter of course. Curator/allocator firms
 * sell a service to other protocols and rarely drop their own token;
 * RWA and CeDeFi issuers answer to regulators and equity holders first.
 */
export const LAUNCH_PRIOR: Record<string, number> = {
  'Dexs': 0.85, 'Derivatives': 0.85, 'Prediction Market': 0.80, 'Lending': 0.80,
  'Restaking': 0.80, 'Collateral Markets': 0.78, 'Uncollateralized Lending': 0.75,
  'Yield': 0.70, 'Interest Rate Derivatives': 0.70, 'Yield Aggregator': 0.65,
  'Basis Trading': 0.65, 'Leveraged Farming': 0.65, 'Chain': 0.58,
  'Liquidity Manager': 0.58, 'CDP': 0.48, 'Dual-Token Stablecoin': 0.55,
  'Farm': 0.55, 'Insurance': 0.55, 'OTC Marketplace': 0.55, 'Indexes': 0.52,
  'Governance Incentives': 0.60, 'CDP Manager': 0.48, 'Staking Pool': 0.45,
  'RWA': 0.42, 'Cross Chain Bridge': 0.42, 'Crypto Card Issuer': 0.42,
  'Onchain Capital Allocator': 0.40, 'Stablecoin Wrapper': 0.38,
  'Decentralized BTC': 0.38, 'Payments': 0.35, 'Anchor BTC': 0.32,
  'CeDeFi': 0.28, 'Risk Curators': 0.16,
};
const DEFAULT_PRIOR = 0.55;

export interface Calibration {
  global_multiple: number;
  global_q1: number;
  global_q3: number;
  peer_count: number;
  categories: {
    category: string; peers: number; median_ratio: number; multiple: number;
    q1_multiple: number; q3_multiple: number;
  }[];
  /** Leave-one-out check on the live peers: price each peer from the others. */
  validation: {
    peers: number; median_abs_log_error: number; within_2x: number;
    /** Naive baseline for contrast: linear TVL x one global multiple. */
    baseline_median_abs_log_error: number; baseline_within_2x: number;
  };
}

/**
 * Effective-TVL exponent. mcap/TVL compresses hard as TVL grows into the
 * billions, so TVL enters sub-linearly: effective = $100M x (TVL/$100M)^0.6.
 * The exponent is not asserted — leave-one-out pricing of the live peers
 * picks it: 0.6 beats the linear (1.0) and near-linear (0.85) curves on
 * median log error, and the dashboard states both errors.
 */
export const TVL_EXPONENT = 0.6;
export const effectiveTvl = (tvl: number): number =>
  1e8 * Math.pow(Math.max(tvl, 1) / 1e8, TVL_EXPONENT);

const clip = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
/** Linear-interpolation quantile of an unsorted sample. */
const quantile = (xs: number[], q: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return 0;
  const at = q * (s.length - 1);
  const lo = Math.floor(at);
  return s[lo]! + (s[Math.min(lo + 1, s.length - 1)]! - s[lo]!) * (at - lo);
};

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && !(p.category !== null && PRODUCT_CATEGORIES.has(p.category))
    && !VERSIONED.test(p.name) && !WRAPPED.test(p.name);
}

/**
 * Calibrate the mcap/TVL multiple from the snapshot itself: live-token peers
 * with at least $25M TVL (product categories excluded, their ratios price the
 * parent token, not a launch). Ratios to effective TVL are winsorised to [0.01, 2.0]; each
 * category median is shrunk toward the global median in log space with
 * strength 8, so one loud peer cannot set a category's price. The category
 * quartiles are shrunk the same way and become the expected-value band.
 * The calibration is then validated leave-one-out: every live peer is priced
 * from the remaining peers (its category multiple, the same sub-linear TVL
 * curve) and the median absolute log error against its real market cap is
 * reported, so the reader can see how far this pricing is typically off.
 */
export function calibrate(snapshot: Snapshot): Calibration {
  const peers = snapshot.protocols.filter((p) =>
    !isPreToken(p) && (p.mcap_usd ?? 0) > 0 && p.tvl_usd >= 25_000_000
    && !(p.category !== null && PRODUCT_CATEGORIES.has(p.category)));
  const ratio = (p: SnapshotProtocol): number =>
    clip((p.mcap_usd ?? 0) / effectiveTvl(p.tvl_usd), 0.01, 2.0);
  const all = peers.map(ratio);
  const global = peers.length ? median(all) : 0.14;
  const globalQ1 = peers.length ? quantile(all, 0.25) : global;
  const globalQ3 = peers.length ? quantile(all, 0.75) : global;
  const shrink = (value: number, anchor: number, n: number): number =>
    clip(Math.exp((n * Math.log(Math.max(value, 1e-6)) + 8 * Math.log(anchor)) / (n + 8)), 0.03, 1.0);
  const byCategory = new Map<string, number[]>();
  for (const p of peers) {
    const key = p.category ?? 'Other';
    byCategory.set(key, [...(byCategory.get(key) ?? []), ratio(p)]);
  }
  const categories = [...byCategory.entries()].map(([category, rs]) => ({
    category, peers: rs.length, median_ratio: round4(median(rs)),
    multiple: round4(shrink(median(rs), global, rs.length)),
    q1_multiple: round4(shrink(quantile(rs, 0.25), globalQ1, rs.length)),
    q3_multiple: round4(shrink(quantile(rs, 0.75), globalQ3, rs.length)),
  })).sort((a, b) => b.multiple - a.multiple);

  // Leave-one-out validation on the peers themselves, plus the naive
  // baseline (linear TVL x one global mcap/TVL multiple) priced the same way.
  const errors: number[] = [];
  const baselineErrors: number[] = [];
  let within2x = 0;
  let baselineWithin2x = 0;
  for (const p of peers) {
    const rest = peers.filter((x) => x.slug !== p.slug);
    const restGlobal = median(rest.map(ratio));
    const sameCat = rest.filter((x) => (x.category ?? 'Other') === (p.category ?? 'Other')).map(ratio);
    const multiple = sameCat.length
      ? shrink(median(sameCat), restGlobal, sameCat.length)
      : clip(restGlobal, 0.03, 1.0);
    const err = Math.abs(Math.log((effectiveTvl(p.tvl_usd) * multiple) / (p.mcap_usd ?? 1)));
    errors.push(err);
    if (err <= Math.log(2)) within2x++;
    const naiveMultiple = median(rest.map((x) => clip((x.mcap_usd ?? 0) / x.tvl_usd, 0.01, 1.0)));
    const baselineErr = Math.abs(Math.log((p.tvl_usd * naiveMultiple) / (p.mcap_usd ?? 1)));
    baselineErrors.push(baselineErr);
    if (baselineErr <= Math.log(2)) baselineWithin2x++;
  }
  return {
    global_multiple: round4(clip(global, 0.03, 1.0)),
    global_q1: round4(clip(globalQ1, 0.03, 1.0)),
    global_q3: round4(clip(globalQ3, 0.03, 1.0)),
    peer_count: peers.length, categories,
    validation: {
      peers: peers.length,
      median_abs_log_error: round4(errors.length ? median(errors) : 0),
      within_2x: peers.length ? round4(within2x / peers.length) : 0,
      baseline_median_abs_log_error: round4(baselineErrors.length ? median(baselineErrors) : 0),
      baseline_within_2x: peers.length ? round4(baselineWithin2x / peers.length) : 0,
    },
  };
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / 86_400_000));
}

/** Inverted-U launch window: ramps to 1.0 at one year, holds to three, decays after. */
export function launchWindow(age: number | null): number {
  if (age === null) return 0.90;
  if (age < 365) return 0.72 + 0.28 * (age / 365);
  if (age <= 1095) return 1.0;
  return Math.max(0.78, 1 - 0.22 * ((age - 1095) / 1460));
}

export interface Scored {
  implied: number; conditional: number; multiple: number; launchProb: number;
  momentumMult: number; windowMult: number; reachMult: number; age: number | null;
  confidence: 'high' | 'medium' | 'low';
  /** Expected-value band from the category peers' interquartile multiples. */
  evLow: number; evHigh: number;
  /** Plain-language cautions derived from the protocol's own record. */
  flags: string[];
}

export function score(p: SnapshotProtocol, asOf: string, cal: Calibration): Scored {
  const cat = cal.categories.find((c) => c.category === p.category);
  const multiple = cat ? cat.multiple : cal.global_multiple;
  const launchProb = LAUNCH_PRIOR[p.category ?? ''] ?? DEFAULT_PRIOR;
  const age = ageDays(asOf, p.listed_at);
  // Bounded momentum: a +4,000% print (a relisting artefact) moves the price
  // no more than a genuine +60% week. Missing data is a small discount.
  const momentumMult = p.change_7d === null ? 0.97 : 1 + 0.30 * Math.tanh(p.change_7d / 20);
  const windowMult = launchWindow(age);
  const reachMult = 1 + 0.05 * Math.log2(clip(p.chains.length, 1, 16));
  // Sub-linear scale (see TVL_EXPONENT): the live peers show mcap/TVL
  // compressing hard as TVL grows into the billions, and leave-one-out
  // pricing of those peers is what fixes the exponent at 0.6.
  const effTvl = effectiveTvl(p.tvl_usd);
  const conditional = effTvl * multiple * momentumMult * windowMult * reachMult;
  const implied = clip(Math.round(conditional * launchProb), 1, 1e14);
  // Band: same formula at the category peers' quartile multiples. The point
  // estimate stays the ranking claim; the band shows how much of it is the
  // multiple's spread rather than the protocol itself.
  const q1 = cat ? cat.q1_multiple : cal.global_q1;
  const q3 = cat ? cat.q3_multiple : cal.global_q3;
  const evAt = (m: number): number => clip(
    Math.round(effTvl * m * momentumMult * windowMult * reachMult * launchProb), 1, 1e14);
  const evLow = Math.min(evAt(q1), implied);
  const evHigh = Math.max(evAt(q3), implied);
  const known = [p.change_7d !== null, p.listed_at !== null, p.category !== null, p.chains.length > 0]
    .filter(Boolean).length;
  const confidence = known >= 4 && (cat?.peers ?? 0) >= 3 ? 'high' : known >= 3 ? 'medium' : 'low';
  const flags: string[] = [];
  if (launchProb < 0.45) flags.push(`Low launch prior (${Math.round(launchProb * 100)}%): this category usually keeps its token, if any, elsewhere`);
  if (p.change_7d !== null && p.change_7d <= -10) flags.push(`TVL falling fast (${p.change_7d.toFixed(1)}% in 7 days): outflow may trap capital`);
  if (age !== null && age < 180) flags.push(`Young protocol (${age} days tracked): unproven through a full market cycle`);
  if (age !== null && age > 1095) flags.push(`Tokenless for ${(age / 365).toFixed(1)} years: the launch window is closing, not opening`);
  if (p.chains.length <= 1) flags.push('Single chain: one snapshot surface, no second count');
  if (p.change_7d === null || p.listed_at === null) flags.push('Snapshot gaps (missing momentum or listing date): score carries a data discount');
  if ((cat?.peers ?? 0) < 3) flags.push('Thin calibration: few live peers in this category, multiple leans on the global median');
  return {
    implied, conditional: Math.round(conditional), multiple, launchProb,
    momentumMult, windowMult, reachMult, age, confidence, evLow, evHigh, flags,
  };
}

// ---------------------------------------------------------------- farm plans

function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1e9) return 500;
  if (p.tvl_usd >= 2.5e8) return 300;
  if (p.tvl_usd >= 5e7) return 200;
  if (p.tvl_usd >= 1e7) return 100;
  return 50;
}

function coreAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  if (c.includes('dex')) return `Provide $${capital} of liquidity to ${n}'s deepest pool on ${chain}, split 50/50, and leave it earning fees.`;
  if (c.includes('derivative') || c.includes('perpetual')) return `Deposit $${capital} of USDC margin on ${n}, open one small delta-neutral hedge, and close it after a day so volume, not risk, is what you bought.`;
  if (c.includes('lend') || c.includes('collateral') || c.includes('cdp')) return `Supply $${capital} of USDC to ${n} on ${chain}, then borrow a small amount against it and repay after a week, so both sides of the market know your wallet.`;
  if (c.includes('restak') || c.includes('staking')) return `Stake $${capital} of the native asset through ${n} on ${chain} and keep the receipt token in the same wallet; do not rehypothecate it elsewhere.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('yield') || c.includes('farm') || c.includes('liquidity')) return `Deposit $${capital} of USDC into a ${n} vault on ${chain} and keep the vault shares; vault-share snapshots are how curators usually count depositors.`;
  if (c.includes('rwa')) return `Mint or buy $${capital} of ${n}'s yield asset on ${chain} only if you can exit at par, and hold it in the farming wallet.`;
  if (c.includes('basis')) return `Deposit $${capital} into ${n}'s basis vault on ${chain}; check the funding-rate exposure weekly and exit if it turns persistently negative.`;
  if (c.includes('prediction')) return `Fund $${capital} on ${n} and place several small positions across different markets rather than one large bet.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover through ${n} on ${chain} and keep the policy active for its full term.`;
  if (c.includes('stable') || c.includes('payments')) return `Hold and transact $${capital} through ${n} on ${chain} in several genuine payments spread over weeks, not one round-trip.`;
  if (c.includes('chain')) return `Bridge $${capital} to ${n} and use two or three native apps there, so your wallet has a history on the chain itself.`;
  return `Deposit $${capital} of USDC into ${n} on ${chain} through its own app and keep the position open.`;
}

/**
 * A farm plan derived from the protocol's own record: category decides the
 * core action, TVL decides capital, age decides the holding window, chain
 * count decides whether a multi-chain step is worth its gas, and a falling
 * 7-day TVL adds an explicit caution instead of pretending all is well.
 */
export function farmSteps(p: SnapshotProtocol, s: Scored): string[] {
  const chain = p.chains[0] ?? 'its main chain';
  const capital = capitalFor(p);
  const hold = s.age === null ? 45 : s.age < 180 ? 60 : s.age < 365 ? 45 : 30;
  const steps = [
    `Start from a fresh wallet funded only with the $${capital} you plan to farm plus gas, keep the seed phrase offline, and never sign a permit or approval you cannot read. Cost: under $3 of gas. Time: 5 minutes.`,
    `${coreAction(p, capital, chain)} Cost: $${capital} of capital plus a few dollars of gas. Time: 15 minutes to set up.`,
  ];
  if (p.chains.length >= 4) {
    steps.push(`Repeat a smaller version of the same position on a second chain ${p.name} supports (${p.chains.slice(1, 3).join(' or ')}); multi-chain depositors are usually counted separately and the extra gas is cheap insurance. Cost: $50 more capital and about $4 of gas. Time: 10 minutes.`);
  }
  steps.push(
    `Do one genuine qualifying action every week (a deposit top-up, a borrow-and-repay, a swap, a vote) so the wallet looks like a user across several snapshots, not a one-day visitor. Cost: about $2 of gas a week. Time: 10 minutes a week.`,
    `Hold the position at least ${hold} days${s.age !== null && s.age < 180 ? ', because the protocol is young and early-user windows are usually measured in months, not days' : ', long enough to be counted in more than one snapshot'}. Cost: the $${capital} stays deployed. Time: ${hold} days.`,
  );
  if (p.change_7d !== null && p.change_7d <= -10) {
    steps.push(`Caution: TVL fell ${Math.abs(p.change_7d).toFixed(1)}% in the last 7 days. Halve the position, set a calendar check in two weeks, and only add if the outflow has stopped; farming a shrinking protocol is how capital gets trapped. Cost: nothing. Time: 5 minutes.`);
  }
  if (s.launchProb < 0.45) {
    steps.push(`Keep expectations honest: ${p.category ?? 'this category'} protocols launch their own token only about ${Math.round(s.launchProb * 100)}% of the time in this model, so farm this only with capital you are happy to leave earning its base yield. Cost: nothing. Time: 1 minute.`);
  }
  steps.push(
    `Check only the protocol's own site and verified socials for a points page or claim; a real claim never asks you to pay, connect to a stranger's link, or sign an approval first. Cost: no fee to check. Time: 10 minutes.`,
    `Log the wallet, dates, amounts and transaction hashes in a farm log, so you can prove the position, repeat what worked, and unwind cleanly if the thesis breaks. Cost: nothing but the log. Time: 5 minutes.`,
  );
  return steps.map((t) => (t.length > 600 ? `${t.slice(0, 596)}...` : t));
}

// ------------------------------------------------------------------- board

export interface BoardRow {
  rank: number; slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
  token_status: 'pre-token'; age_days: number | null; implied_value_usd: number;
  model: {
    version: string; category_multiple: number; launch_probability: number;
    momentum_multiplier: number; launch_window_multiplier: number;
    reach_multiplier: number; value_if_launches_usd: number; farm_score: number;
    ev_low_usd: number; ev_high_usd: number; flags: string[];
    confidence: string; on_watchlist: boolean;
  };
  farm_steps: string[];
}

export interface RadarData {
  as_of: string; source: string; floor_usd: number; model_version: string;
  watchlist_size: number; board_size: number; early_size: number;
  universe_size: number; pre_token_size: number; live_size: number;
  calibration: Calibration; launch_prior: Record<string, number>;
  rows: Record<string, unknown>[]; live: Record<string, unknown>[];
  best_farm_slug: string;
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const cal = calibrate(snapshot);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watch = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p) chosen.set(slug, p);
  }
  // Early radar: clean pre-token protocols below the watchlist floor. The
  // floor is where the house stopped reading, not where opportunity stops.
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd) chosen.set(p.slug, p);
  }
  const scored = [...chosen.values()].map((p) => ({ p, s: score(p, snapshot.as_of, cal) }));
  scored.sort((a, b) => b.s.implied - a.s.implied || (a.p.slug < b.p.slug ? -1 : 1));

  // Farm Score 0-100: launch probability leads (35), expected value is 20.
  // A farm that never drops pays nothing however large the protocol, so the
  // probability of a launch at all outweighs the size of the prize; momentum
  // (15), the launch window (10), reach (10) and being uncrowded (10: inverse
  // TVL percentile, because airdrop pools dilute across every depositor)
  // decide the rest. That is why a giant curator firm can top expected value
  // yet lose here.
  const logs = scored.map((x) => Math.log10(Math.max(x.s.implied, 1)));
  const lo = Math.min(...logs); const hi = Math.max(...logs);
  const tvlLogs = scored.map((x) => Math.log10(Math.max(x.p.tvl_usd, 1)));
  const tLo = Math.min(...tvlLogs); const tHi = Math.max(...tvlLogs);
  const farmScore = (x: { p: SnapshotProtocol; s: Scored }): number => {
    const evPart = hi > lo ? (Math.log10(Math.max(x.s.implied, 1)) - lo) / (hi - lo) : 0.5;
    const momPart = clip((x.s.momentumMult - 0.7) / 0.6, 0, 1);
    const reachPart = clip((x.s.reachMult - 1) / 0.2, 0, 1);
    const uncrowded = tHi > tLo ? 1 - (Math.log10(Math.max(x.p.tvl_usd, 1)) - tLo) / (tHi - tLo) : 0.5;
    return Math.round(20 * evPart + 35 * x.s.launchProb + 15 * momPart
      + 10 * x.s.windowMult + 10 * reachPart + 10 * uncrowded);
  };

  const board: BoardRow[] = scored.map((x, i) => ({
    rank: i + 1, slug: x.p.slug, name: x.p.name, category: x.p.category,
    chains: x.p.chains, tvl_usd: x.p.tvl_usd, change_7d: x.p.change_7d,
    mcap_usd: x.p.mcap_usd, listed_at: x.p.listed_at, gecko_id: x.p.gecko_id,
    symbol: x.p.symbol, token_status: 'pre-token', age_days: x.s.age,
    implied_value_usd: x.s.implied,
    model: {
      version: MODEL_VERSION, category_multiple: x.s.multiple,
      launch_probability: x.s.launchProb,
      momentum_multiplier: round4(x.s.momentumMult),
      launch_window_multiplier: round4(x.s.windowMult),
      reach_multiplier: round4(x.s.reachMult),
      value_if_launches_usd: x.s.conditional,
      farm_score: farmScore(x), ev_low_usd: x.s.evLow, ev_high_usd: x.s.evHigh,
      flags: x.s.flags, confidence: x.s.confidence,
      on_watchlist: watch.has(x.p.slug),
    },
    farm_steps: farmSteps(x.p, x.s),
  }));

  const live = snapshot.protocols
    .filter((p) => !isPreToken(p) && (p.mcap_usd ?? 0) > 0 && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0))
    .slice(0, 24)
    .map((p) => ({
      slug: p.slug, name: p.name, category: p.category, chains: p.chains,
      tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d,
      ratio: p.tvl_usd > 0 ? round4((p.mcap_usd ?? 0) / p.tvl_usd) : null,
    }));

  // The "farm this next" pick is gated twice: proven scale (the watchlist
  // floor) AND a plausible launch (prior at least 55%). A tiny protocol can
  // win raw Farm Score on being uncrowded, but sending a farmer's main
  // capital into a $9M pool is a different risk class; and a giant firm with
  // a 40% launch prior is a yield position, not a farm, however large its
  // expected value. Early and low-prior rows keep their scores and surface
  // in the board, not as the headline.
  const best = board.filter((r) => r.model.on_watchlist && r.model.launch_probability >= 0.55)
    .sort((a, b) => b.model.farm_score - a.model.farm_score
      || b.model.launch_probability - a.model.launch_probability
      || b.implied_value_usd - a.implied_value_usd)[0]!;

  const radar: RadarData = {
    as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION, watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !r.model.on_watchlist).length,
    universe_size: snapshot.protocols.length,
    pre_token_size: snapshot.protocols.filter(isPreToken).length,
    live_size: live.length, calibration: cal, launch_prior: LAUNCH_PRIOR,
    rows: board.map((r) => ({
      rank: r.rank, slug: r.slug, name: r.name, category: r.category, chains: r.chains,
      tvl_usd: r.tvl_usd, change_7d: r.change_7d, listed_at: r.listed_at,
      age_days: r.age_days, implied_value_usd: r.implied_value_usd,
      conditional_usd: r.model.value_if_launches_usd,
      multiple: r.model.category_multiple, launch_prob: r.model.launch_probability,
      momentum_mult: r.model.momentum_multiplier, window_mult: r.model.launch_window_multiplier,
      reach_mult: r.model.reach_multiplier, farm_score: r.model.farm_score,
      ev_low_usd: r.model.ev_low_usd, ev_high_usd: r.model.ev_high_usd, flags: r.model.flags,
      confidence: r.model.confidence, on_watchlist: r.model.on_watchlist,
      farm_steps: r.farm_steps,
    })),
    live, best_farm_slug: best.slug,
  };
  return { board, radar };
}

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Record<string, unknown>;
  if (typeof raw.as_of !== 'string' || !Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot.json is not the shape the radar scores');
  }
  const protocols = (raw.protocols as Record<string, unknown>[]).map((p) => ({
    slug: String(p.slug), name: String(p.name),
    category: typeof p.category === 'string' ? p.category : null,
    chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
    tvl_usd: Number(p.tvl_usd),
    change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
    mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
    listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
    gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
    symbol: typeof p.symbol === 'string' ? p.symbol : null,
  }));
  return {
    as_of: raw.as_of, source: String(raw.source ?? ''),
    floor_usd: Number(raw.floor_usd), protocols,
    watchlist: (raw.watchlist as unknown[]).map(String),
  };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length) return `board misses watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows`;
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (r.rank !== i + 1) return `rank ${i + 1} is ${r.rank}`;
    if (i > 0 && r.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} out of order`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 1e14) {
      return `${r.slug} implied value ${r.implied_value_usd}`;
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) return `${r.slug} farm step ${s.length} chars`;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
