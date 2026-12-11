// PeerLens v5 entrypoint. Reads the sealed snapshot, prices every pre-token
// candidate off the traded peers, and writes board.json, the dashboard data,
// and the dossier. Deterministic: same snapshot in, same bytes out.

import { readFileSync, writeFileSync, mkdirSync, cpSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-board.ts";
import {
  type Snapshot, type Protocol, isCandidate, ageYears,
  fitModel, priceWith, gradeVariant, VARIANTS, farmPlan,
} from "./lib/model.ts";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const inputPath = args.includes("--input")
  ? args[args.indexOf("--input") + 1]
  : (process.env.MAKEFUN_INPUT ?? "/input/snapshot.json");
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

const snapshot = JSON.parse(readFileSync(inputPath, "utf8")) as Snapshot;
const watchlist = new Set(snapshot.watchlist);
const peers = snapshot.protocols.filter(
  (p) => p.mcap_usd != null && p.mcap_usd > 0 && p.tvl_usd >= 5_000_000,
);
const candidates = snapshot.protocols.filter(isCandidate);

// Grade every layer combination leave-one-out, then price with the winner.
const variants = VARIANTS.map((v) => gradeVariant(peers, snapshot.as_of, v.name, v.layers));
const chosen = [...variants].sort(
  (a, b) => (b.spearman + b.within2x) - (a.spearman + a.within2x),
)[0];
const calibration = Math.min(1.25, Math.max(0.8, chosen.medianRatio));
const fit = fitModel(peers, chosen.layers);

function nearestPeers(p: Protocol) {
  return peers
    .filter((q) => q.category === p.category)
    .sort((a, b) => Math.abs(Math.log10(a.tvl_usd / p.tvl_usd)) - Math.abs(Math.log10(b.tvl_usd / p.tvl_usd)))
    .slice(0, 5)
    .map((q) => ({
      name: q.name, symbol: q.symbol, tvl_usd: q.tvl_usd,
      mcap_usd: q.mcap_usd, ratio: (q.mcap_usd ?? 0) / q.tvl_usd,
    }));
}

const priced = candidates.map((p) => {
  const layers = priceWith(fit, p, snapshot.as_of);
  const implied = Math.max(1, Math.round(layers.rawUsd * calibration));
  const plan = farmPlan(p, implied);
  return {
    slug: p.slug, name: p.name, category: p.category, chains: p.chains,
    tvl_usd: p.tvl_usd, change_7d: p.change_7d, listed_at: p.listed_at,
    age_years: ageYears(p, snapshot.as_of),
    watchlist: watchlist.has(p.slug),
    implied_value_usd: implied,
    multiple: implied / p.tvl_usd,
    layers: {
      size_usd: Math.round(layers.sizeUsd * calibration),
      category_factor: layers.categoryFactor,
      ecosystem_factor: layers.ecosystemFactor,
      tilt_factor: layers.tiltFactor,
    },
    plan: {
      stake_usd: plan.stakeUsd, season_days: plan.seasonDays,
      gas_usd: plan.gasUsd, fees_usd: plan.feesUsd,
      opportunity_usd: plan.opportunityUsd, all_in_cost_usd: plan.allInCostUsd,
      farmer_capital_usd: plan.farmerCapitalUsd,
      base_net_usd: plan.baseNetUsd, downside_net_usd: plan.downsideNetUsd,
      upside_net_usd: plan.upsideNetUsd, break_even_usd: plan.breakEvenUsd,
    },
    farm_steps: plan.steps,
    peers: nearestPeers(p),
  };
}).sort((a, b) => b.implied_value_usd - a.implied_value_usd);

const rows = priced.map((r, i) => ({ ...r, rank: i + 1 }));

const launched = peers
  .map((p) => ({
    slug: p.slug, name: p.name, symbol: p.symbol, category: p.category,
    chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd,
    ratio: (p.mcap_usd ?? 0) / p.tvl_usd, change_7d: p.change_7d,
    age_years: ageYears(p, snapshot.as_of),
  }))
  .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0));

const data = {
  meta: {
    as_of: snapshot.as_of, source: snapshot.source,
    scanned: snapshot.protocols.length,
    candidates: rows.length,
    watchlist_size: snapshot.watchlist.length,
    watchlist_covered: rows.filter((r) => r.watchlist).length,
    peers: peers.length,
    chosen_variant: chosen.name,
    calibration,
    slope: fit.slope, intercept: fit.intercept,
    validation: {
      spearman: chosen.spearman, median_ratio: chosen.medianRatio,
      within_2x: chosen.within2x, median_abs_log_err: chosen.medianAbsLogErr,
    },
    variants: variants.map((v) => ({
      name: v.name, spearman: v.spearman, median_ratio: v.medianRatio,
      within_2x: v.within2x, median_abs_log_err: v.medianAbsLogErr,
      chosen: v.name === chosen.name,
    })),
  },
  rows,
  launched,
};

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "board.json"), JSON.stringify({ rows: rows.map((r) => ({
  slug: r.slug, name: r.name, rank: r.rank,
  implied_value_usd: r.implied_value_usd, farm_steps: r.farm_steps,
})) }, null, 1));
cpSync(join(here, "dashboard"), join(outDir, "dashboard"), { recursive: true });
cpSync(join(here, "screenshots"), join(outDir, "screenshots"), { recursive: true });
writeFileSync(join(outDir, "data.js"),
  `window.RADAR = ${JSON.stringify(data)};\n`);
writeFileSync(join(outDir, "dossier.json"),
  buildDossier(outDir, { text_max_bytes: 65536 }));
console.log(`board rows=${rows.length} watchlist=${data.meta.watchlist_covered}/${snapshot.watchlist.length} variant="${chosen.name}" rho=${chosen.spearman.toFixed(3)} within2x=${(chosen.within2x * 100).toFixed(0)}% calib=x${calibration.toFixed(3)}`);

