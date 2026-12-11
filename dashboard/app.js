// PeerLens dashboard. Renders the board, the already-launched peers the
// prices are fitted on, and the method page with the leave-one-out
// validation that chose the model. All data comes from window.RADAR,
// written by main.ts from the sealed snapshot; the page needs no network.

(function () {
  var D = window.RADAR, M = D.meta;
  var state = { tab: "board", detail: null };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function money(v) {
    if (v == null) return "—";
    var a = Math.abs(v), sign = v < 0 ? "−" : "";
    if (a >= 1e9) return sign + "$" + (a / 1e9).toFixed(2) + "B";
    if (a >= 1e6) return sign + "$" + (a / 1e6).toFixed(1) + "M";
    if (a >= 1e3) return sign + "$" + (a / 1e3).toFixed(1) + "K";
    return sign + "$" + Math.round(a);
  }
  function pct(v) {
    if (v == null) return "—";
    return '<span class="' + (v >= 0 ? "up" : "down") + '">' +
      (v >= 0 ? "+" : "") + v.toFixed(1) + "%</span>";
  }
  function age(v) { return v == null ? "—" : v.toFixed(1) + "y"; }
  function el(id) { return document.getElementById(id); }

  el("snapshot-note").innerHTML =
    "Snapshot as of <b>" + esc(M.as_of) + "</b><br>DefiLlama sealed snapshot";
  el("colophon").textContent =
    "PeerLens · model: " + M.chosen_variant + " · fit on " + M.peers +
    " traded peers (log-log size line, slope " + M.slope.toFixed(3) +
    ") · leave-one-out Spearman ρ " + M.validation.spearman.toFixed(3) +
    ", " + Math.round(M.validation.within_2x * 100) +
    "% of peers re-priced inside a 2× band sight unseen · calibration ×" +
    M.calibration.toFixed(3) + ". Implied values are this board's claim, " +
    "not a prediction that a token will be issued. A protocol listed here " +
    "records no token on DefiLlama, which is not proof it has none.";

  var kpis = [
    [M.scanned, "Protocols scanned"],
    [M.candidates, "Pre-token candidates"],
    [M.watchlist_covered + " / " + M.watchlist_size, "Watchlist covered"],
    [M.peers, "Launched peers priced from"],
    ["ρ " + M.validation.spearman.toFixed(3), "Backtest rank score"],
    ["×" + M.calibration.toFixed(2), "Median value accuracy"],
    [Math.round(M.validation.within_2x * 100) + "%", "Peers inside 2×, unseen"],
  ];
  el("kpis").innerHTML = kpis.map(function (k) {
    return '<div class="kpi"><div class="v">' + esc(k[0]) +
      '</div><div class="l">' + esc(k[1]) + "</div></div>";
  }).join("");

  // Filter options are derived from the board itself, never hardcoded.
  function fillSelect(id, values) {
    var sel = el(id);
    values.forEach(function (v) {
      var o = document.createElement("option");
      o.value = v; o.textContent = v; sel.appendChild(o);
    });
  }
  fillSelect("category", [...new Set(D.rows.map((r) => r.category || "Uncategorised"))].sort());
  fillSelect("chain", [...new Set(D.rows.flatMap((r) => r.chains))].sort());

  function filteredRows() {
    var q = el("search").value.trim().toLowerCase();
    var cat = el("category").value, chain = el("chain").value;
    var wlOnly = el("watchlist-only").checked;
    var rows = D.rows.filter(function (r) {
      if (q && (r.name + " " + r.slug).toLowerCase().indexOf(q) < 0) return false;
      if (cat && (r.category || "Uncategorised") !== cat) return false;
      if (chain && r.chains.indexOf(chain) < 0) return false;
      if (wlOnly && !r.watchlist) return false;
      return true;
    });
    var key = {
      value: (r) => -r.implied_value_usd, tvl: (r) => -r.tvl_usd,
      change: (r) => -(r.change_7d ?? -1e9), age: (r) => -(r.age_years ?? -1),
      multiple: (r) => -r.multiple, net: (r) => -r.plan.base_net_usd,
    }[el("sort").value];
    return rows.sort((a, b) => key(a) - key(b));
  }

  function boardView() {
    var rows = filteredRows();
    el("showing").textContent = "Showing " + rows.length + " of " + D.rows.length + " protocols";
    var html = "<table><thead><tr><th>#</th><th>Protocol</th><th>Category</th>" +
      "<th>Chains</th><th class='num'>TVL</th><th class='num'>7D</th>" +
      "<th class='num'>Age</th><th class='num'>Implied value</th>" +
      "<th class='num'>× TVL</th><th class='num'>Farm base net</th></tr></thead><tbody>";
    rows.forEach(function (r) {
      html += '<tr data-slug="' + esc(r.slug) + '"><td>' + r.rank + "</td>" +
        '<td><span class="name">' + esc(r.name) + "</span>" +
        (r.watchlist ? '<span class="badge">watchlist</span>' : "") +
        '<div class="slug">' + esc(r.slug) + "</div></td>" +
        "<td>" + esc(r.category || "—") + "</td>" +
        "<td>" + esc(r.chains.slice(0, 3).join(", ")) +
        (r.chains.length > 3 ? " +" + (r.chains.length - 3) : "") + "</td>" +
        '<td class="num">' + money(r.tvl_usd) + "</td>" +
        '<td class="num">' + pct(r.change_7d) + "</td>" +
        '<td class="num">' + age(r.age_years) + "</td>" +
        '<td class="num"><b>' + money(r.implied_value_usd) + "</b></td>" +
        '<td class="num">' + r.multiple.toFixed(2) + "×</td>" +
        '<td class="num">' + money(r.plan.base_net_usd) + "</td></tr>";
    });
    el("view").innerHTML = html + "</tbody></table>";
    el("view").querySelectorAll("tr[data-slug]").forEach(function (tr) {
      tr.addEventListener("click", function () {
        state.detail = tr.getAttribute("data-slug"); render();
      });
    });
  }

  function detailView(slug) {
    var r = D.rows.find((x) => x.slug === slug);
    if (!r) { state.detail = null; return boardView(); }
    el("showing").textContent = "";
    var L = r.layers, P = r.plan;
    var afterCat = L.size_usd * L.category_factor;
    var afterEco = afterCat * L.ecosystem_factor;
    var cards = [
      ["Implied launch value", money(r.implied_value_usd)],
      ["TVL", money(r.tvl_usd)],
      ["Implied multiple", r.multiple.toFixed(2) + "× TVL"],
      ["TVL change, 7d", r.change_7d == null ? "—" : (r.change_7d >= 0 ? "+" : "") + r.change_7d.toFixed(1) + "%"],
      ["Tracked since", r.listed_at || "—"],
      ["Years with no token", r.age_years == null ? "—" : r.age_years.toFixed(1)],
      ["Chains", r.chains.length],
    ];
    var html = '<button class="back" id="back">← Back to the board</button>' +
      "<h2>" + esc(r.name) + "</h2>" +
      '<div class="chips"><span class="chip">rank #' + r.rank + " of " + D.rows.length +
      '</span><span class="chip">' + esc(r.category || "Uncategorised") + "</span>" +
      (r.watchlist ? '<span class="chip">house watchlist</span>' : "") +
      '<span class="chip">' + esc(r.chains.join(", ")) + "</span></div>" +
      '<div class="cards">' + cards.map(function (c) {
        return '<div class="card"><div class="l">' + esc(c[0]) +
          '</div><div class="v">' + esc(c[1]) + "</div></div>";
      }).join("") + "</div>" +
      '<p class="note">' + esc(r.name) + " runs on " + esc(r.chains.join(", ")) +
      ". It records no token on DefiLlama, which is not proof it has none.</p>" +

      "<h3>How this value is built</h3>" +
      "<table><thead><tr><th>Layer</th><th>What it does</th>" +
      "<th class='num'>Factor</th><th class='num'>Value so far</th></tr></thead><tbody>" +
      "<tr><td>Size line</td><td>What protocols of this TVL are worth once launched, " +
      "from the fitted size line over the " + M.peers + " launched peers, calibration included.</td>" +
      "<td class='num'>—</td><td class='num'>" + money(L.size_usd) + "</td></tr>" +
      "<tr><td>Category peers</td><td>How " + esc(r.category || "uncategorised") +
      " launches have priced against the size line, shrunk by how many there are.</td>" +
      "<td class='num'>×" + L.category_factor.toFixed(2) + "</td>" +
      "<td class='num'>" + money(afterCat) + "</td></tr>" +
      "<tr><td>Ecosystem</td><td>How " + esc(r.chains[0] || "home-chain") +
      "-first protocols have priced after the category is counted.</td>" +
      "<td class='num'>×" + L.ecosystem_factor.toFixed(2) + "</td>" +
      "<td class='num'>" + money(afterEco) + "</td></tr>" +
      "<tr><td>Momentum &amp; age</td><td>Seven-day TVL growth and years run with no token. " +
      "Kept deliberately weak: the backtest gives them little weight of their own.</td>" +
      "<td class='num'>×" + L.tilt_factor.toFixed(2) + "</td>" +
      "<td class='num'><b>" + money(r.implied_value_usd) + "</b></td></tr>" +
      "</tbody></table>" +

      "<h3>Launched peers it is priced from</h3>" +
      "<table><thead><tr><th>Peer</th><th>Symbol</th><th class='num'>TVL</th>" +
      "<th class='num'>Market cap</th><th class='num'>Mcap / TVL</th></tr></thead><tbody>" +
      r.peers.map(function (q) {
        return "<tr><td>" + esc(q.name) + "</td><td>" + esc(q.symbol || "—") +
          "</td><td class='num'>" + money(q.tvl_usd) + "</td><td class='num'>" +
          money(q.mcap_usd) + "</td><td class='num'>" + q.ratio.toFixed(2) + "×</td></tr>";
      }).join("") + "</tbody></table>" +

      "<h3>The farm plan, costed and diluted</h3>" +
      '<div class="split"><div class="panel"><h3>Season economics (' + P.season_days + ' days)</h3>' +
      "<table><tbody>" +
      "<tr><td>Stake (working capital)</td><td class='num'>" + money(P.stake_usd) + "</td></tr>" +
      "<tr><td>Gas, weekly actions</td><td class='num'>−" + money(P.gas_usd) + "</td></tr>" +
      "<tr><td>Swap + bridge fees</td><td class='num'>−" + money(P.fees_usd) + "</td></tr>" +
      "<tr><td>Opportunity cost of parked stake (5%/yr)</td><td class='num'>−" + money(P.opportunity_usd) + "</td></tr>" +
      "<tr><td>All-in season cost</td><td class='num'>−" + money(P.all_in_cost_usd) + "</td></tr>" +
      "<tr><td>Rival farmer capital assumed (2% of TVL)</td><td class='num'>" + money(P.farmer_capital_usd) + "</td></tr>" +
      "<tr><td>Base-case net (5% farmer pool)</td><td class='num'><b>" + money(P.base_net_usd) + "</b></td></tr>" +
      "<tr><td>Downside net (2% pool, 3× rival capital)</td><td class='num'>" + money(P.downside_net_usd) + "</td></tr>" +
      "<tr><td>Upside net (8% pool, half the rival capital)</td><td class='num'>" + money(P.upside_net_usd) + "</td></tr>" +
      "<tr><td>Break-even launch value</td><td class='num'>" + money(P.break_even_usd) + "</td></tr>" +
      "</tbody></table>" +
      '<p class="note">The return is split pro-rata against every other farmer, ' +
      "so one wallet earns a thin slice. Plan on the downside number.</p></div>" +
      '<div class="panel"><h3>How the plan runs</h3><ol class="steps">' +
      r.farm_steps.map((s) => "<li>" + esc(s) + "</li>").join("") +
      "</ol></div></div>";
    el("view").innerHTML = html;
    el("back").addEventListener("click", function () { state.detail = null; render(); });
  }

  function launchedView() {
    el("showing").textContent = D.launched.length + " launched peers the prices are fitted on";
    var html = '<p class="note">These protocols already trade. They are not ranked ' +
      "for farming; they are the evidence. Every implied value on the board is the " +
      "size line through these points, corrected by category and ecosystem.</p>" +
      "<table><thead><tr><th>Protocol</th><th>Symbol</th><th>Category</th>" +
      "<th class='num'>TVL</th><th class='num'>Market cap</th>" +
      "<th class='num'>Mcap / TVL</th><th class='num'>7D</th><th class='num'>Age</th></tr></thead><tbody>";
    D.launched.forEach(function (r) {
      html += "<tr><td><span class='name'>" + esc(r.name) + "</span><div class='slug'>" +
        esc(r.slug) + "</div></td><td>" + esc(r.symbol || "—") + "</td><td>" +
        esc(r.category || "—") + "</td><td class='num'>" + money(r.tvl_usd) +
        "</td><td class='num'>" + money(r.mcap_usd) + "</td><td class='num'>" +
        r.ratio.toFixed(2) + "×</td><td class='num'>" + pct(r.change_7d) +
        "</td><td class='num'>" + age(r.age_years) + "</td></tr>";
    });
    el("view").innerHTML = html + "</tbody></table>";
  }

  function methodView() {
    el("showing").textContent = "";
    var V = M.validation;
    var html = "<h2>Method &amp; validation</h2>" +
      '<p class="note">The model is fitted only on the snapshot\'s own figures: ' +
      "TVL, seven-day growth, category, ecosystem, and how long each protocol has " +
      "run with no token recorded. No name is hardcoded; a protocol earns its rank " +
      "from those figures alone. The board separates the " + D.rows.length +
      " pre-token candidates from the " + M.peers + " already-launched peers, and " +
      "covers all " + M.watchlist_size + " watchlist protocols.</p>" +
      "<h3>Which layers earned their place (leave-one-out on " + M.peers + " peers)</h3>" +
      "<table><thead><tr><th>Variant</th><th class='num'>Spearman ρ</th>" +
      "<th class='num'>Median actual ÷ predicted</th><th class='num'>Inside 2×</th>" +
      "<th class='num'>Median |log error|</th><th>Verdict</th></tr></thead><tbody>" +
      M.variants.map(function (v) {
        return '<tr' + (v.chosen ? ' class="chosen-row"' : "") + "><td>" + esc(v.name) +
          "</td><td class='num'>" + v.spearman.toFixed(3) + "</td><td class='num'>×" +
          v.median_ratio.toFixed(3) + "</td><td class='num'>" +
          Math.round(v.within_2x * 100) + "%</td><td class='num'>" +
          v.median_abs_log_err.toFixed(3) + "</td><td>" +
          (v.chosen ? "<b>prices this board</b>" : "dropped") + "</td></tr>";
      }).join("") + "</tbody></table>" +
      '<p class="note">Each peer was re-priced by a fit that never saw it. The chosen ' +
      "variant ranks unseen launches at ρ " + V.spearman.toFixed(3) + " and lands " +
      Math.round(V.within_2x * 100) + "% of them inside a 2× band. Prices carry the " +
      "×" + M.calibration.toFixed(3) + " leave-one-out median calibration, so the " +
      "median peer is priced right by construction and the errors above are what remain.</p>" +
      "<h3>How a farm plan is costed</h3>" +
      '<p class="note">Stake is tiered by TVL ($2.5K–$15K) for one 120-day season. ' +
      "Gas, swap/bridge fees, and the opportunity cost of parking the stake at 5%/yr " +
      "are charged up front. The return side assumes farmers split 5% of the implied " +
      "launch value pro-rata against rival farmer capital of 2% of TVL, so the nets " +
      "are thin slices, not jackpots. Every plan prints its downside (2% pool, 3× " +
      "rival capital) and its break-even launch value next to the base case.</p>" +
      "<h3>What this board does not claim</h3>" +
      '<p class="note">It does not predict whether or when a token is issued. ' +
      "DefiLlama recording no token is not proof a protocol has none. Implied values " +
      "are this entry's claim, fitted from the snapshot, and the validation table " +
      "above is the honest size of their error.</p>";
    el("view").innerHTML = html;
  }

  function render() {
    el("controls").style.display = state.tab === "board" && !state.detail ? "" : "none";
    el("tabs").querySelectorAll("button").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-tab") === state.tab);
    });
    if (state.tab === "launched") return launchedView();
    if (state.tab === "method") return methodView();
    if (state.detail) return detailView(state.detail);
    boardView();
  }

  el("tabs").addEventListener("click", function (e) {
    var tab = e.target.getAttribute && e.target.getAttribute("data-tab");
    if (tab) { state.tab = tab; state.detail = null; render(); }
  });
  ["search", "category", "chain", "watchlist-only", "sort"].forEach(function (id) {
    el(id).addEventListener("input", render);
    el(id).addEventListener("change", render);
  });

  // Screenshot hooks: ?view=detail|filtered|launched|method renders that state.
  var params = new URLSearchParams(location.search);
  var view = params.get("view");
  if (view === "detail") state.detail = D.rows[1] ? D.rows[1].slug : D.rows[0].slug;
  if (view === "filtered") el("category").value = "Dexs";
  if (view === "launched" || view === "method") state.tab = view;
  render();
})();
