"use strict";
/* LongTail Radar — Solana narrative & momentum analytics.
   All market data comes from the CoinGecko API through a server-side proxy
   (/api/cg) so the API key never reaches the browser. If the live API is
   unreachable or rate-limited, the app falls back to a timestamped snapshot
   of real CoinGecko data (data/snapshot.json) and says so on screen. */

const $ = (s) => document.querySelector(s);
const state = {
  tokens: [], categories: [], trending: [], pools: [], global: null,
  sortKey: "market_cap", sortDir: -1,
  watchlist: new Set(JSON.parse(localStorage.getItem("ltr-watchlist") || "[]")),
  snapshotAt: null,
};

/* Solana-relevant CoinGecko categories shown in the narrative rotation panel. */
const NARRATIVES = [
  ["solana-meme-coins", "Solana Meme"],
  ["pump-fun", "Pump.fun"],
  ["letsbonk-fun-ecosystem", "BONK.fun"],
  ["xstocks-ecosystem", "Tokenized Stocks (xStocks)"],
  ["depin", "DePIN"],
  ["ai-agents", "AI Agents"],
  ["believe-app-ecosystem", "Believe.app"],
  ["bagsapp-ecosystem", "BagsApp"],
  ["token-2022", "Token-2022"],
  ["liquid-staking-tokens", "Liquid Staking"],
];

/* Stablecoins / tokenized cash sit at the top of the ecosystem category by
   market cap but carry no momentum signal, so analytics exclude them. */
const STABLE_SYMBOLS = new Set(["usdt","usdc","usds","usde","usdg","pyusd","usdy","usd1","ousd","usdgo","dai","usyc","buidl","paxg","xaut","eurc","usdc.e"]);
const isStable = (t) => STABLE_SYMBOLS.has((t.symbol || "").toLowerCase()) ||
  (t.current_price > 0.97 && t.current_price < 1.03 && /usd/i.test(t.name + t.symbol));
const analyticTokens = () => state.tokens.filter((t) => !isStable(t));

/* ---------- formatting ---------- */
const fmtUsd = (v, digits) => {
  if (v == null || isNaN(v)) return "—";
  if (digits == null) digits = v >= 1 ? 2 : v >= 0.01 ? 4 : 6;
  return "$" + Number(v).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
};
const fmtBig = (v) => {
  if (v == null || isNaN(v)) return "—";
  const a = Math.abs(v);
  if (a >= 1e12) return "$" + (v / 1e12).toFixed(2) + "T";
  if (a >= 1e9) return "$" + (v / 1e9).toFixed(2) + "B";
  if (a >= 1e6) return "$" + (v / 1e6).toFixed(1) + "M";
  if (a >= 1e3) return "$" + (v / 1e3).toFixed(1) + "K";
  return fmtUsd(v);
};
const fmtPct = (v) => (v == null || isNaN(v) ? "—" : (v > 0 ? "+" : "") + Number(v).toFixed(2) + "%");
const pctClass = (v) => (v == null || isNaN(v) ? "flat" : v > 0.05 ? "pos" : v < -0.05 ? "neg" : "flat");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ---------- data layer ---------- */
async function cg(path) {
  const r = await fetch("/api/cg?path=" + encodeURIComponent(path));
  if (!r.ok) throw new Error("CoinGecko proxy " + r.status);
  return r.json();
}
const ENDPOINTS = {
  markets: "/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=100&page=1&sparkline=true&price_change_percentage=1h,24h,7d,30d",
  categories: "/coins/categories",
  trending: "/search/trending",
  global: "/global",
  pools: "/onchain/networks/solana/trending_pools",
};

async function loadData() {
  $("#data-status").textContent = "loading live data…";
  try {
    const [markets, categories, trending, global, pools] = await Promise.allSettled([
      cg(ENDPOINTS.markets), cg(ENDPOINTS.categories), cg(ENDPOINTS.trending),
      cg(ENDPOINTS.global), cg(ENDPOINTS.pools),
    ]);
    if (markets.status !== "fulfilled" || !Array.isArray(markets.value) || !markets.value.length)
      throw new Error("markets unavailable");
    state.tokens = markets.value;
    state.categories = categories.status === "fulfilled" ? categories.value : [];
    state.trending = trending.status === "fulfilled" ? (trending.value.coins || []) : [];
    state.global = global.status === "fulfilled" ? global.value.data : null;
    state.pools = pools.status === "fulfilled" ? (pools.value.data || []) : [];
    state.snapshotAt = null;
    $("#snapshot-banner").classList.add("hidden");
    const st = $("#data-status");
    st.textContent = "● live · CoinGecko API";
    st.classList.add("live");
  } catch (e) {
    // Honest fallback: a real, timestamped snapshot — never fabricated numbers.
    const snap = await (await fetch("data/snapshot.json")).json();
    state.tokens = snap.markets; state.categories = snap.categories;
    state.trending = snap.trending; state.global = snap.global; state.pools = snap.pools || [];
    state.snapshotAt = snap.fetched_at;
    const b = $("#snapshot-banner");
    b.textContent = "⚠ Live CoinGecko API is unreachable or rate-limited right now — showing a cached snapshot of real CoinGecko data fetched " +
      new Date(snap.fetched_at).toLocaleString() + ". Hit Refresh to retry live data.";
    b.classList.remove("hidden");
    $("#data-status").textContent = "● cached snapshot";
    $("#data-status").classList.remove("live");
  }
  enrich();
  renderAll();
  $("#updated-at").textContent = "Last updated " + new Date().toLocaleString() +
    (state.snapshotAt ? " (snapshot data)" : " · live from the CoinGecko API");
}

/* ---------- derived metrics ---------- */
function momentum(t) {
  // Transparent formula (also in README): trend across 1h/24h/7d, damped,
  // plus a turnover kicker so quiet-but-churning tokens surface.
  const h1 = t.price_change_percentage_1h_in_currency || 0;
  const h24 = t.price_change_percentage_24h_in_currency || 0;
  const d7 = t.price_change_percentage_7d_in_currency || 0;
  const trend = 0.45 * Math.tanh(h24 / 12) + 0.3 * Math.tanh(d7 / 30) + 0.25 * Math.tanh(h1 / 4);
  const churn = Math.min(t.turnover || 0, 1) * 0.25 * Math.sign(h24 || 1);
  return Math.round((trend + churn) * 100);
}
function enrich() {
  for (const t of state.tokens) {
    t.turnover = t.market_cap > 0 ? (t.total_volume || 0) / t.market_cap : 0;
    t.momentum = momentum(t);
  }
}
const byChange = (key, dir) => analyticTokens()
  .filter((t) => t[key] != null && (t.market_cap || 0) > 5e6)
  .sort((a, b) => dir * (b[key] - a[key]));

/* ---------- signals (the insight layer) ---------- */
function buildSignals() {
  const toks = analyticTokens().filter((t) => (t.market_cap || 0) > 1e6);
  const signals = [];
  if (!toks.length) return signals;
  const sol = state.tokens.find((t) => t.id === "solana");
  const green = toks.filter((t) => (t.price_change_percentage_24h_in_currency || 0) > 0).length;
  const breadth = Math.round((green / toks.length) * 100);
  const ecoMcap = toks.reduce((s, t) => s + (t.market_cap || 0), 0);
  const ecoVol = toks.reduce((s, t) => s + (t.total_volume || 0), 0);

  signals.push({
    kind: breadth >= 60 ? "good" : breadth <= 40 ? "bad" : "warn",
    title: `Market breadth: ${breadth}% green`,
    body: `${green} of ${toks.length} tracked Solana-ecosystem tokens are up in 24h. ` +
      (breadth >= 60 ? "This is a broad move, not one token carrying the tape."
        : breadth <= 40 ? "Weakness is broad — rallies in single names are swimming against the current."
        : "The tape is split; stock-picking matters more than beta today."),
  });

  if (sol) {
    const exSol = ecoMcap - (sol.market_cap || 0);
    signals.push({
      kind: "info",
      title: `SOL is ${((sol.market_cap / ecoMcap) * 100).toFixed(0)}% of the tracked ecosystem`,
      body: `SOL ${fmtUsd(sol.current_price)} (${fmtPct(sol.price_change_percentage_24h_in_currency)} 24h). ` +
        `The long tail ex-SOL is ${fmtBig(exSol)} of market cap doing ${fmtBig(ecoVol)} of 24h volume — ` +
        `that's where the dispersion (and the stories) live.`,
    });
  }

  const churn = [...toks].sort((a, b) => b.turnover - a.turnover)[0];
  if (churn && churn.turnover > 0.15) signals.push({
    kind: "warn",
    title: `Highest churn: ${churn.name} (${churn.symbol.toUpperCase()})`,
    body: `24h volume is ${(churn.turnover * 100).toFixed(0)}% of its entire market cap (${fmtBig(churn.total_volume)} vs ${fmtBig(churn.market_cap)}), ` +
      `price ${fmtPct(churn.price_change_percentage_24h_in_currency)} in 24h. Turnover this high means the float is changing hands fast — momentum or distribution, rarely calm.`,
  });

  const quiet = toks.filter((t) => t.id !== churn?.id && t.turnover > 0.25 && Math.abs(t.price_change_percentage_24h_in_currency || 0) < 3)
    .sort((a, b) => b.turnover - a.turnover)[0];
  if (quiet) signals.push({
    kind: "info",
    title: `Quiet accumulation candidate: ${quiet.name}`,
    body: `${quiet.symbol.toUpperCase()} traded ${(quiet.turnover * 100).toFixed(0)}% of its market cap in 24h while price moved only ` +
      `${fmtPct(quiet.price_change_percentage_24h_in_currency)}. Heavy volume, flat price = someone is absorbing supply. Worth a look before it moves, not after.`,
  });

  const over = toks.filter((t) => (t.price_change_percentage_7d_in_currency || 0) > 40)
    .sort((a, b) => b.price_change_percentage_7d_in_currency - a.price_change_percentage_7d_in_currency)[0];
  if (over) signals.push({
    kind: "warn",
    title: `Overextended: ${over.name} ${fmtPct(over.price_change_percentage_7d_in_currency)} in 7d`,
    body: `${over.symbol.toUpperCase()} is the hottest 7-day runner in the ecosystem (${fmtPct(over.price_change_percentage_24h_in_currency)} in the last 24h, ` +
      `${fmtPct(over.ath_change_percentage)} from its all-time high). Parabolic weeks mean-revert more often than they continue.`,
  });

  const bounce = toks.filter((t) => (t.ath_change_percentage || 0) < -80 && (t.price_change_percentage_24h_in_currency || 0) > 8)
    .sort((a, b) => b.price_change_percentage_24h_in_currency - a.price_change_percentage_24h_in_currency)[0];
  if (bounce) signals.push({
    kind: "info",
    title: `Deep-drawdown bounce: ${bounce.name}`,
    body: `${bounce.symbol.toUpperCase()} is still ${fmtPct(bounce.ath_change_percentage)} below its ATH but popped ` +
      `${fmtPct(bounce.price_change_percentage_24h_in_currency)} in 24h on ${fmtBig(bounce.total_volume)} volume. ` +
      `Dead-cat bounce or first sign of life? Turnover is ${(bounce.turnover * 100).toFixed(0)}% — ${bounce.turnover > 0.2 ? "real interest" : "thin, be careful"}.`,
  });

  const cats = narrativeRows();
  if (cats.length > 2) {
    const big = cats.filter((c) => (c.market_cap || 0) > 1e7);
    const lead = [...big].sort((a, b) => (b.market_cap_change_24h || 0) - (a.market_cap_change_24h || 0))[0];
    const lag = [...big].sort((a, b) => (a.market_cap_change_24h || 0) - (b.market_cap_change_24h || 0))[0];
    if (lead.id !== lag.id) signals.push({
      kind: "good",
      title: `Narrative rotation: ${lead.label} leads, ${lag.label} lags`,
      body: `${lead.label} market cap ${fmtPct(lead.market_cap_change_24h)} in 24h (${fmtBig(lead.market_cap)}) vs ${lag.label} ` +
        `${fmtPct(lag.market_cap_change_24h)} (${fmtBig(lag.market_cap)}). Capital is rotating — the spread between sectors is the story, not SOL alone.`,
    });
  }
  return signals.slice(0, 6);
}

/* ---------- narratives ---------- */
function narrativeRows() {
  const map = new Map(state.categories.map((c) => [c.id, c]));
  // The solana-ecosystem category itself reports a null market cap, so the
  // share denominator is the tracked ecosystem total (ex-stablecoins).
  const ecoMcap = analyticTokens().reduce((sum, t) => sum + (t.market_cap || 0), 0);
  return NARRATIVES.map(([id, label]) => {
    const c = map.get(id);
    if (!c || !c.market_cap) return null;
    return { ...c, label, share: ecoMcap ? (c.market_cap / ecoMcap) * 100 : null };
  }).filter(Boolean);
}

/* ---------- rendering ---------- */
function renderKpis() {
  const toks = analyticTokens();
  const sol = toks.find((t) => t.id === "solana");
  const ecoMcap = toks.reduce((s, t) => s + (t.market_cap || 0), 0);
  const ecoVol = toks.reduce((s, t) => s + (t.total_volume || 0), 0);
  const green = toks.filter((t) => (t.price_change_percentage_24h_in_currency || 0) > 0).length;
  const g = state.global;
  const cards = [
    ["SOL price", sol ? fmtUsd(sol.current_price) : "—",
      sol ? `<span class="${pctClass(sol.price_change_percentage_24h_in_currency)}">${fmtPct(sol.price_change_percentage_24h_in_currency)} 24h</span>` : ""],
    ["Ecosystem mcap (ex-stables)", fmtBig(ecoMcap), `<span class="flat">${toks.length} tokens</span>`],
    ["Ecosystem volume 24h", fmtBig(ecoVol),
      `<span class="flat">turnover ${ecoMcap ? ((ecoVol / ecoMcap) * 100).toFixed(1) : "—"}%</span>`],
    ["Breadth (24h green)", toks.length ? Math.round((green / toks.length) * 100) + "%" : "—",
      `<span class="flat">${green}/${toks.length} tokens up</span>`],
    ["Global crypto mcap", g ? fmtBig(g.total_market_cap?.usd) : "—",
      g ? `<span class="${pctClass(g.market_cap_change_percentage_24h_usd)}">${fmtPct(g.market_cap_change_percentage_24h_usd)} 24h</span>` : ""],
    ["BTC dominance", g ? (g.market_cap_percentage?.btc || 0).toFixed(1) + "%" : "—",
      g ? `<span class="flat">ETH ${(g.market_cap_percentage?.eth || 0).toFixed(1)}%</span>` : ""],
  ];
  $("#kpis").innerHTML = cards.map(([l, v, d]) =>
    `<div class="kpi"><div class="label">${l}</div><div class="value">${v}</div><div class="delta">${d}</div></div>`).join("");
}

function renderSignals() {
  $("#signals").innerHTML = buildSignals().map((s) =>
    `<article class="signal ${s.kind}"><h3>${esc(s.title)}</h3><p>${esc(s.body)}</p></article>`).join("")
    || `<p class="skeleton">No signals yet.</p>`;
}

function renderNarratives() {
  const rows = narrativeRows();
  const max = Math.max(...rows.map((r) => r.market_cap || 0), 1);
  $("#narratives").innerHTML = rows.map((r) => `
    <article class="narrative">
      <h3>${esc(r.label)} <span class="${pctClass(r.market_cap_change_24h)}">${fmtPct(r.market_cap_change_24h)}</span></h3>
      <div class="bar"><i style="width:${Math.max(2, ((r.market_cap || 0) / max) * 100)}%"></i></div>
      <div class="meta"><span>${fmtBig(r.market_cap)} mcap</span><span>vol ${fmtBig(r.volume_24h)}</span>
      <span>${r.share != null ? r.share.toFixed(1) + "% of eco" : ""}</span></div>
    </article>`).join("") || `<p class="skeleton">Category data unavailable.</p>`;
}

function moverList(el, rows, key) {
  el.innerHTML = rows.slice(0, 5).map((t) => `
    <li data-id="${esc(t.id)}"><img onerror="this.style.visibility='hidden'" src="${esc(t.image)}" alt="">
      <span class="name">${esc(t.name)} <span class="sym">${esc(t.symbol)}</span></span>
      <span>${fmtUsd(t.current_price)}</span>
      <strong class="${pctClass(t[key])}">${fmtPct(t[key])}</strong></li>`).join("")
    || `<li class="skeleton">No data</li>`;
  el.querySelectorAll("li[data-id]").forEach((li) =>
    li.addEventListener("click", () => openDetail(li.dataset.id)));
}

function sparkline(prices, up) {
  if (!prices || prices.length < 2) return "";
  const w = 110, h = 32, min = Math.min(...prices), max = Math.max(...prices), span = max - min || 1;
  const pts = prices.map((p, i) => `${(i / (prices.length - 1)) * w},${h - 3 - ((p - min) / span) * (h - 6)}`).join(" ");
  return `<svg width="${w}" height="${h}" aria-hidden="true"><polyline points="${pts}" fill="none"
    stroke="${up ? "#14f195" : "#ff5470"}" stroke-width="1.8"/></svg>`;
}

function renderTable() {
  const q = $("#search").value.trim().toLowerCase();
  const filter = $("#filter").value;
  const mincap = Number($("#mincap").value);
  const hideStables = $("#hide-stables").checked;
  let rows = state.tokens.filter((t) =>
    (!hideStables || !isStable(t)) &&
    (t.market_cap || 0) >= mincap &&
    (!q || t.name.toLowerCase().includes(q) || t.symbol.toLowerCase().includes(q)) &&
    (filter === "all" ||
      (filter === "gainers" && (t.price_change_percentage_24h_in_currency || 0) > 0) ||
      (filter === "losers" && (t.price_change_percentage_24h_in_currency || 0) < 0) ||
      (filter === "hot" && t.turnover > 0.2) ||
      (filter === "watchlist" && state.watchlist.has(t.id))));
  rows.sort((a, b) => {
    const va = a[state.sortKey], vb = b[state.sortKey];
    if (va == null) return 1; if (vb == null) return -1;
    return state.sortDir * (va - vb);
  });
  $("#table-count").textContent = `— ${rows.length} of ${state.tokens.length} tokens · data by CoinGecko`;
  $("#token-rows").innerHTML = rows.map((t) => {
    const momCls = t.momentum >= 45 ? "hot" : t.momentum >= 15 ? "warm" : t.momentum <= -35 ? "cold" : "cool";
    return `<tr data-id="${esc(t.id)}">
      <td>${t.market_cap_rank ?? "—"}</td>
      <td><span class="token-cell"><img onerror="this.style.visibility='hidden'" src="${esc(t.image)}" alt="" loading="lazy">
        <span>${esc(t.name)} <span class="sym">${esc(t.symbol)}</span></span></span></td>
      <td class="num">${fmtUsd(t.current_price)}</td>
      <td class="num ${pctClass(t.price_change_percentage_1h_in_currency)}">${fmtPct(t.price_change_percentage_1h_in_currency)}</td>
      <td class="num ${pctClass(t.price_change_percentage_24h_in_currency)}">${fmtPct(t.price_change_percentage_24h_in_currency)}</td>
      <td class="num ${pctClass(t.price_change_percentage_7d_in_currency)}">${fmtPct(t.price_change_percentage_7d_in_currency)}</td>
      <td class="num">${fmtBig(t.market_cap)}</td>
      <td class="num">${fmtBig(t.total_volume)}</td>
      <td class="num">${(t.turnover * 100).toFixed(1)}%</td>
      <td class="num"><span class="mom ${momCls}">${t.momentum > 0 ? "+" : ""}${t.momentum}</span></td>
      <td>${sparkline(t.sparkline_in_7d?.price, (t.price_change_percentage_7d_in_currency || 0) >= 0)}</td>
      <td><button class="star ${state.watchlist.has(t.id) ? "on" : ""}" data-star="${esc(t.id)}"
        title="Toggle watchlist" aria-label="Toggle watchlist for ${esc(t.name)}">★</button></td>
    </tr>`;
  }).join("") || `<tr><td colspan="12" class="skeleton">No tokens match. Try clearing the search/filter.</td></tr>`;
  $("#token-rows").querySelectorAll("tr[data-id]").forEach((tr) =>
    tr.addEventListener("click", (e) => { if (!e.target.dataset.star) openDetail(tr.dataset.id); }));
  $("#token-rows").querySelectorAll("[data-star]").forEach((b) =>
    b.addEventListener("click", () => {
      state.watchlist.has(b.dataset.star) ? state.watchlist.delete(b.dataset.star) : state.watchlist.add(b.dataset.star);
      localStorage.setItem("ltr-watchlist", JSON.stringify([...state.watchlist]));
      renderTable();
    }));
}

function renderPools() {
  const el = $("#pools");
  if (!state.pools.length) {
    el.innerHTML = `<p class="skeleton">Onchain pool data is not available on the current CoinGecko plan right now — the rest of the radar is unaffected.</p>`;
    return;
  }
  el.innerHTML = state.pools.slice(0, 6).map((p) => {
    const a = p.attributes || {};
    const ch = a.price_change_percentage?.h24;
    return `<div class="pool"><span class="name">${esc(a.name || "pool")}</span>
      <span class="hint">${esc(a.dex_id || "")}</span>
      <span>${a.base_token_price_usd ? fmtUsd(Number(a.base_token_price_usd)) : ""}</span>
      <strong class="${pctClass(ch)}">${fmtPct(ch)}</strong>
      <span class="hint">liq ${fmtBig(a.reserve_in_usd ? Number(a.reserve_in_usd) : null)}</span></div>`;
  }).join("");
}

function renderTrending() {
  $("#trending").innerHTML = state.trending.slice(0, 7).map(({ item }) => `
    <div class="trend"><img onerror="this.style.visibility='hidden'" src="${esc(item.small)}" alt="">
      <span class="name">${esc(item.name)} <span class="sym">${esc(item.symbol)}</span></span>
      <span class="hint">rank #${item.market_cap_rank ?? "—"}</span>
      <span>${item.data?.price != null ? fmtUsd(item.data.price) : ""}</span>
      <strong class="${pctClass(item.data?.price_change_percentage_24h?.usd)}">${fmtPct(item.data?.price_change_percentage_24h?.usd)}</strong>
    </div>`).join("") || `<p class="skeleton">Trending data unavailable.</p>`;
}

function renderAll() {
  renderKpis(); renderSignals(); renderNarratives();
  moverList($("#gainers"), byChange("price_change_percentage_24h_in_currency", 1), "price_change_percentage_24h_in_currency");
  moverList($("#losers"), byChange("price_change_percentage_24h_in_currency", -1), "price_change_percentage_24h_in_currency");
  renderTable(); renderPools(); renderTrending();
}

/* ---------- token detail ---------- */
async function openDetail(id) {
  const t = state.tokens.find((x) => x.id === id);
  if (!t) return;
  const modal = $("#modal"), body = $("#modal-body");
  modal.classList.remove("hidden");
  body.innerHTML = `
    <h2><img onerror="this.style.visibility='hidden'" src="${esc(t.image)}" alt="" style="width:34px;height:34px;border-radius:50%;vertical-align:-8px">
      ${esc(t.name)} <span class="sym" style="color:var(--muted)">${esc(t.symbol.toUpperCase())}</span></h2>
    <p class="hint">Rank #${t.market_cap_rank ?? "—"} · Solana ecosystem · data by CoinGecko</p>
    <div class="detail-grid">
      <div class="kpi"><div class="label">Price</div><div class="value">${fmtUsd(t.current_price)}</div>
        <div class="delta ${pctClass(t.price_change_percentage_24h_in_currency)}">${fmtPct(t.price_change_percentage_24h_in_currency)} 24h</div></div>
      <div class="kpi"><div class="label">Market cap</div><div class="value">${fmtBig(t.market_cap)}</div></div>
      <div class="kpi"><div class="label">Volume 24h</div><div class="value">${fmtBig(t.total_volume)}</div>
        <div class="delta flat">turnover ${(t.turnover * 100).toFixed(1)}%</div></div>
      <div class="kpi"><div class="label">Momentum</div><div class="value">${t.momentum > 0 ? "+" : ""}${t.momentum}</div>
        <div class="delta flat">7d ${fmtPct(t.price_change_percentage_7d_in_currency)} · 30d ${fmtPct(t.price_change_percentage_30d_in_currency)}</div></div>
      <div class="kpi"><div class="label">All-time high</div><div class="value">${fmtUsd(t.ath)}</div>
        <div class="delta ${pctClass(t.ath_change_percentage)}">${fmtPct(t.ath_change_percentage)} from ATH</div></div>
      <div class="kpi"><div class="label">Circulating supply</div><div class="value">${t.circulating_supply ? Number(t.circulating_supply).toLocaleString("en-US", { maximumFractionDigits: 0 }) : "—"}</div></div>
    </div>
    <div class="range-btns">
      <button class="btn ghost range active" data-days="7" type="button">7d</button>
      <button class="btn ghost range" data-days="30" type="button">30d</button>
      <button class="btn ghost range" data-days="90" type="button">90d</button>
    </div>
    <canvas class="chart" id="detail-chart" width="640" height="220"></canvas>
    <div id="mint-box" style="margin-top:16px"><p class="skeleton">Loading Solana mint address…</p></div>`;
  const draw = async (days) => {
    body.querySelectorAll(".range").forEach((b) => b.classList.toggle("active", b.dataset.days == days));
    try {
      const data = await cg(`/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=${days}`);
      drawChart($("#detail-chart"), (data.prices || []).map((p) => p[1]));
    } catch {
      // Fall back to the 7d sparkline we already have — still real CoinGecko data.
      drawChart($("#detail-chart"), t.sparkline_in_7d?.price || []);
    }
  };
  body.querySelectorAll(".range").forEach((b) => b.addEventListener("click", () => draw(b.dataset.days)));
  draw(7);
  try {
    const coin = await cg(`/coins/${encodeURIComponent(id)}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false`);
    const mint = coin.platforms?.solana;
    $("#mint-box").innerHTML = id === "solana" ? `
      <p class="hint">SOL is Solana's native asset — it has no mint address. Wrapped SOL (wSOL) mint:
      <span class="mint" style="display:block;margin-top:6px">So11111111111111111111111111111111111111112</span></p>
      <p class="row" style="margin-top:10px">
        <a class="btn ghost" href="https://explorer.solana.com" target="_blank" rel="noopener">Solana Explorer ↗</a>
        <a class="btn ghost" href="https://solscan.io" target="_blank" rel="noopener">Solscan ↗</a>
      </p>` : mint ? `
      <p class="hint" style="margin:0 0 6px">Solana mint address (verify on-chain before trusting any token with this name):</p>
      <div class="mint">${esc(mint)}</div>
      <p class="row" style="margin-top:10px">
        <a class="btn ghost" href="https://solscan.io/token/${encodeURIComponent(mint)}" target="_blank" rel="noopener">Solscan ↗</a>
        <a class="btn ghost" href="https://explorer.solana.com/address/${encodeURIComponent(mint)}" target="_blank" rel="noopener">Solana Explorer ↗</a>
        <a class="btn ghost" href="https://www.coingecko.com/en/coins/${encodeURIComponent(id)}" target="_blank" rel="noopener">CoinGecko ↗</a>
      </p>` : `<p class="hint">No Solana mint listed for this asset on CoinGecko.
        <a href="https://www.coingecko.com/en/coins/${encodeURIComponent(id)}" target="_blank" rel="noopener">View on CoinGecko ↗</a></p>`;
  } catch {
    $("#mint-box").innerHTML = `<p class="hint">Mint lookup unavailable right now.
      <a href="https://www.coingecko.com/en/coins/${encodeURIComponent(id)}" target="_blank" rel="noopener">View on CoinGecko ↗</a></p>`;
  }
}

function drawChart(canvas, prices) {
  if (!canvas || !prices.length) return;
  const ctx = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height, pad = 14;
  const min = Math.min(...prices), max = Math.max(...prices), span = max - min || 1;
  const up = prices[prices.length - 1] >= prices[0];
  ctx.clearRect(0, 0, W, H);
  ctx.beginPath();
  prices.forEach((p, i) => {
    const x = pad + (i / (prices.length - 1)) * (W - pad * 2);
    const y = H - pad - ((p - min) / span) * (H - pad * 2);
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  });
  ctx.strokeStyle = up ? "#14f195" : "#ff5470"; ctx.lineWidth = 2.2; ctx.stroke();
  ctx.lineTo(W - pad, H - pad); ctx.lineTo(pad, H - pad); ctx.closePath();
  ctx.fillStyle = up ? "rgba(20,241,149,.12)" : "rgba(255,84,112,.12)"; ctx.fill();
  ctx.fillStyle = "#8b96b8"; ctx.font = "12px system-ui";
  ctx.fillText("high " + fmtUsd(max), pad, 16);
  ctx.fillText("low " + fmtUsd(min), pad, H - 4);
}

/* ---------- daily brief (media output) ---------- */
function buildBrief() {
  const date = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const sol = state.tokens.find((t) => t.id === "solana");
  const gainers = byChange("price_change_percentage_24h_in_currency", 1).slice(0, 5);
  const losers = byChange("price_change_percentage_24h_in_currency", -1).slice(0, 5);
  const cats = narrativeRows();
  const lead = [...cats].filter((c) => (c.market_cap || 0) > 1e7)
    .sort((a, b) => (b.market_cap_change_24h || 0) - (a.market_cap_change_24h || 0))[0];
  const lines = [
    `# Solana Long Tail — Daily Brief`,
    `_${date} · Data by CoinGecko · Generated by LongTail Radar_`,
    ``,
    sol ? `**SOL** trades at ${fmtUsd(sol.current_price)} (${fmtPct(sol.price_change_percentage_24h_in_currency)} in 24h, ${fmtPct(sol.price_change_percentage_7d_in_currency)} in 7d).` : "",
    lead ? `**Narrative of the day:** ${lead.label} leads Solana sectors, market cap ${fmtPct(lead.market_cap_change_24h)} in 24h to ${fmtBig(lead.market_cap)}.` : "",
    ``, `## Radar signals`, ``,
    ...buildSignals().map((s) => `- **${s.title}.** ${s.body}`),
    ``, `## Top gainers (24h)`, ``,
    ...gainers.map((t, i) => `${i + 1}. ${t.name} (${t.symbol.toUpperCase()}) ${fmtPct(t.price_change_percentage_24h_in_currency)} — ${fmtUsd(t.current_price)}, mcap ${fmtBig(t.market_cap)}`),
    ``, `## Top losers (24h)`, ``,
    ...losers.map((t, i) => `${i + 1}. ${t.name} (${t.symbol.toUpperCase()}) ${fmtPct(t.price_change_percentage_24h_in_currency)} — ${fmtUsd(t.current_price)}, mcap ${fmtBig(t.market_cap)}`),
    ``, `---`, `Not financial advice. Verify mint addresses on Solscan before interacting with any token.`,
  ];
  return lines.filter((l) => l !== "").join("\n");
}

/* ---------- wiring ---------- */
$("#refresh-btn").addEventListener("click", loadData);
["search", "filter", "mincap", "hide-stables"].forEach((id) =>
  $("#" + id).addEventListener("input", renderTable));
document.querySelectorAll("th.sortable").forEach((th) =>
  th.addEventListener("click", () => {
    const k = th.dataset.key;
    if (state.sortKey === k) state.sortDir *= -1;
    else { state.sortKey = k; state.sortDir = -1; }
    renderTable();
  }));
$("#modal-close").addEventListener("click", () => $("#modal").classList.add("hidden"));
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") e.currentTarget.classList.add("hidden"); });
$("#brief-btn").addEventListener("click", () => {
  $("#brief-text").textContent = buildBrief();
  $("#brief-copied").textContent = "";
  $("#brief-modal").classList.remove("hidden");
});
$("#brief-close").addEventListener("click", () => $("#brief-modal").classList.add("hidden"));
$("#brief-modal").addEventListener("click", (e) => { if (e.target.id === "brief-modal") e.currentTarget.classList.add("hidden"); });
$("#brief-copy").addEventListener("click", async () => {
  await navigator.clipboard.writeText($("#brief-text").textContent);
  $("#brief-copied").textContent = "Copied ✓";
});
$("#brief-download").addEventListener("click", () => {
  const blob = new Blob([$("#brief-text").textContent], { type: "text/markdown" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "solana-long-tail-brief-" + new Date().toISOString().slice(0, 10) + ".md";
  a.click(); URL.revokeObjectURL(a.href);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { $("#modal").classList.add("hidden"); $("#brief-modal").classList.add("hidden"); }
});

loadData();
