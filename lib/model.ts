// PeerLens v5 model: price pre-token protocols off the launches that already
// happened. Everything is derived from the sealed snapshot alone.
//
// Method, in one breath: fit log10(market cap) against log10(TVL) over the
// protocols whose token already trades, then add shrunk category and
// ecosystem residual corrections (a group only moves the price as far as its
// sample size earns), plus deliberately weak momentum/age tilts. Which of
// those layers are switched on is not asserted here: every combination is
// graded leave-one-out on the traded peers and the best-scoring combination
// is the one that prices the board. The losing combinations are reported on
// the dashboard, so the reader can see what was tried and dropped.

export interface Protocol {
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
  protocols: Protocol[];
  watchlist: string[];
}

const EXCLUDED_CATEGORIES = new Set([
  "Bridge", "Canonical Bridge", "Liquid Staking", "Liquid Restaking",
  "Restaked BTC", "CEX",
]);
const DAY_MS = 86_400_000;

export function isCandidate(p: Protocol): boolean {
  if (p.mcap_usd != null || p.gecko_id != null || p.symbol != null) return false;
  if (p.category != null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return false;
  if (/\s(v\d+|\d+\.0)$/i.test(p.name)) return false;
  return true;
}

export function ageYears(p: Protocol, asOf: string): number | null {
  if (!p.listed_at) return null;
  const ms = Date.parse(asOf) - Date.parse(p.listed_at);
  return ms < 0 ? null : ms / (365.25 * DAY_MS);
}

interface Layers { category: boolean; ecosystem: boolean; tilt: boolean }
interface Fit {
  slope: number; intercept: number;
  categoryAdj: Map<string, number>;
  chainAdj: Map<string, number>;
  layers: Layers;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const log10 = (v: number) => Math.log10(Math.max(v, 1));

function shrunkMeans(rows: { key: string; resid: number }[], prior: number): Map<string, number> {
  const sums = new Map<string, { s: number; n: number }>();
  for (const r of rows) {
    const e = sums.get(r.key) ?? { s: 0, n: 0 };
    e.s += r.resid; e.n += 1; sums.set(r.key, e);
  }
  const out = new Map<string, number>();
  for (const [k, e] of sums) out.set(k, clamp((e.s / e.n) * (e.n / (e.n + prior)), -0.4, 0.4));
  return out;
}

export function fitModel(peers: Protocol[], layers: Layers): Fit {
  const xs = peers.map((p) => log10(p.tvl_usd));
  const ys = peers.map((p) => log10(p.mcap_usd ?? 1));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let cov = 0, varx = 0;
  xs.forEach((x, i) => { cov += (x - mx) * (ys[i] - my); varx += (x - mx) ** 2; });
  const slope = cov / varx;
  const intercept = my - slope * mx;
  let resid = peers.map((p, i) => ys[i] - (intercept + slope * xs[i]));
  const categoryAdj = layers.category
    ? shrunkMeans(peers.map((p, i) => ({ key: p.category ?? "Uncategorised", resid: resid[i] })), 8)
    : new Map<string, number>();
  resid = peers.map((p, i) => resid[i] - (categoryAdj.get(p.category ?? "Uncategorised") ?? 0));
  const chainAdj = layers.ecosystem
    ? shrunkMeans(peers.map((p, i) => ({ key: p.chains[0] ?? "Unknown", resid: resid[i] })), 10)
    : new Map<string, number>();
  return { slope, intercept, categoryAdj, chainAdj, layers };
}

export interface PriceLayers {
  sizeUsd: number; categoryFactor: number; ecosystemFactor: number;
  tiltFactor: number; rawUsd: number;
}

export function priceWith(fit: Fit, p: Protocol, asOf: string): PriceLayers {
  const sizeLog = fit.intercept + fit.slope * log10(p.tvl_usd);
  const catAdj = fit.categoryAdj.get(p.category ?? "Uncategorised") ?? 0;
  const chainAdj = fit.chainAdj.get(p.chains[0] ?? "Unknown") ?? 0;
  let tilt = 1;
  if (fit.layers.tilt) {
    const momentum = clamp(p.change_7d ?? 0, -25, 25);
    const age = ageYears(p, asOf);
    const ageTerm = age == null ? 0 : clamp(age - 1, -1, 3);
    tilt = Math.exp(0.004 * momentum + 0.03 * ageTerm);
  }
  const rawUsd = 10 ** (sizeLog + catAdj + chainAdj) * tilt;
  return {
    sizeUsd: 10 ** sizeLog,
    categoryFactor: 10 ** catAdj,
    ecosystemFactor: 10 ** chainAdj,
    tiltFactor: tilt,
    rawUsd,
  };
}

function ranks(values: number[]): number[] {
  const order = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array(values.length).fill(0);
  order.forEach(([, idx], r) => { out[idx] = r; });
  return out;
}

export function spearman(a: number[], b: number[]): number {
  const ra = ranks(a), rb = ranks(b), n = a.length;
  const ma = ra.reduce((s, v) => s + v, 0) / n;
  const mb = rb.reduce((s, v) => s + v, 0) / n;
  let cov = 0, va = 0, vb = 0;
  for (let i = 0; i < n; i++) {
    cov += (ra[i] - ma) * (rb[i] - mb);
    va += (ra[i] - ma) ** 2; vb += (rb[i] - mb) ** 2;
  }
  return cov / Math.sqrt(va * vb);
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

export interface VariantScore {
  name: string; layers: Layers; spearman: number;
  medianRatio: number; within2x: number; medianAbsLogErr: number;
}

export function gradeVariant(peers: Protocol[], asOf: string, name: string, layers: Layers): VariantScore {
  const predicted: number[] = [], actual: number[] = [], ratios: number[] = [], errs: number[] = [];
  for (const peer of peers) {
    const fit = fitModel(peers.filter((q) => q.slug !== peer.slug), layers);
    const pred = priceWith(fit, peer, asOf).rawUsd;
    predicted.push(pred); actual.push(peer.mcap_usd ?? 0);
    ratios.push((peer.mcap_usd ?? 0) / pred);
    errs.push(Math.abs(Math.log10((peer.mcap_usd ?? 1) / pred)));
  }
  return {
    name, layers,
    spearman: spearman(predicted, actual),
    medianRatio: median(ratios),
    within2x: ratios.filter((r) => r >= 0.5 && r <= 2).length / ratios.length,
    medianAbsLogErr: median(errs),
  };
}

export const VARIANTS: { name: string; layers: Layers }[] = [
  { name: "Size line only", layers: { category: false, ecosystem: false, tilt: false } },
  { name: "Size + category peers", layers: { category: true, ecosystem: false, tilt: false } },
  { name: "Size + category + ecosystem", layers: { category: true, ecosystem: true, tilt: false } },
  { name: "All layers incl. momentum & age tilt", layers: { category: true, ecosystem: true, tilt: true } },
];

// ---- Farm plan: costed, diluted, and shown as scenarios, not a promise ----
// The plan stakes working capital for one 120-day season. The return side is
// deliberately conservative: farmers as a group are assumed to receive 5% of
// the implied launch value, split pro-rata against every other farmer's
// capital, which we model as 2% of the protocol's TVL (floored at $5M).
// A single wallet therefore earns a thin slice, and the break-even launch
// value is printed next to every plan so the reader sees the bar, not a lure.

export interface FarmPlan {
  stakeUsd: number; seasonDays: number; gasUsd: number; feesUsd: number;
  opportunityUsd: number; allInCostUsd: number;
  farmerCapitalUsd: number; poolShare: number;
  baseNetUsd: number; downsideNetUsd: number; upsideNetUsd: number;
  breakEvenUsd: number; steps: string[];
}

const ACTION_BY_CATEGORY: Record<string, string> = {
  "Risk Curators": "deposit into the curated vaults and keep the position through weekly rebalances",
  "Dexs": "provide liquidity in the deepest pools and route a weekly swap through them",
  "Lending": "supply collateral, borrow a small loop against it, and repay on schedule",
  "Yield": "deposit into the flagship yield vault and compound rewards weekly",
  "RWA": "hold the tokenised-asset position and complete any identity checks early",
  "CDP": "mint a modest stablecoin position and keep the collateral ratio healthy",
  "Onchain Capital Allocator": "allocate to the allocator vaults and stay through rebalancing epochs",
  "Derivatives": "trade small size weekly and keep margin topped up, never levered to liquidation",
};

export function farmPlan(p: Protocol, impliedUsd: number): FarmPlan {
  const stakeUsd = p.tvl_usd >= 1e9 ? 15000 : p.tvl_usd >= 2.5e8 ? 10000 : p.tvl_usd >= 5e7 ? 5000 : 2500;
  const chainsUsed = Math.min(Math.max(p.chains.length, 1), 6);
  const gasUsd = Math.round(18 * chainsUsed + 40);
  const feesUsd = Math.round(stakeUsd * 0.004);
  const opportunityUsd = Math.round(stakeUsd * 0.05 * (120 / 365));
  const allInCostUsd = gasUsd + feesUsd + opportunityUsd;
  const farmerCapitalUsd = Math.max(0.02 * p.tvl_usd, 5_000_000);
  const share = stakeUsd / (stakeUsd + farmerCapitalUsd);
  const net = (value: number, poolPct: number, dilution: number) =>
    Math.round(value * poolPct * (share / dilution) - allInCostUsd);
  const action = ACTION_BY_CATEGORY[p.category ?? ""] ??
    "use the core product weekly with real size, not dust transactions";
  const chainList = p.chains.slice(0, 3).join(", ") || "its home chain";
  const steps = [
    `Week 0 (about 1 hour, $${feesUsd} in swap and bridge fees): move $${stakeUsd.toLocaleString("en-US")} of working capital onto ${chainList} and ${action}.`,
    `Weeks 1-16 (about 20 minutes a week, $${gasUsd} gas budgeted for the season): repeat the core action weekly so the wallet ages into any points window instead of arriving in the final week.`,
    `Keep the position through drawdowns: the $${opportunityUsd} opportunity cost of parking the stake for 120 days at 5%/yr is charged to this plan up front, so the nets below are after it, not before.`,
    `Base case: if farmers split 5% of a $${Math.round(impliedUsd / 1e6)}M launch and rival farmer capital is 2% of TVL, this stake nets about $${net(impliedUsd, 0.05, 1).toLocaleString("en-US")} after all costs. Downside (2% pool, 3x the rival capital) nets about $${net(impliedUsd, 0.02, 3).toLocaleString("en-US")}; treat that as the planning number.`,
    `Break-even: the launch must clear roughly $${Math.round(allInCostUsd / (0.05 * share)).toLocaleString("en-US")} for the base case to pay. Below that, keep the usage history, cut size, and move the capital to the next protocol on the board.`,
    `Exit rule: if TVL falls 40% from the snapshot or the protocol announces a token with no farmer allocation, unwind within a week; the season cost already spent is sunk, the stake is not.`,
  ];
  return {
    stakeUsd, seasonDays: 120, gasUsd, feesUsd, opportunityUsd, allInCostUsd,
    farmerCapitalUsd: Math.round(farmerCapitalUsd), poolShare: share,
    baseNetUsd: net(impliedUsd, 0.05, 1),
    downsideNetUsd: net(impliedUsd, 0.02, 3),
    upsideNetUsd: net(impliedUsd, 0.08, 0.5),
    breakEvenUsd: Math.round(allInCostUsd / (0.05 * share)),
    steps,
  };
}
