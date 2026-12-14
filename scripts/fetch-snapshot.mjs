// Regenerates public/data/snapshot.json — the app's offline/rate-limit
// fallback. It is a verbatim, timestamped copy of real CoinGecko API
// responses (never hand-edited numbers); the UI labels it as cached data
// with the fetch time whenever it is shown.
// Usage: node scripts/fetch-snapshot.mjs   (uses COINGECKO_API_KEY from .env if present)
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
if (existsSync(join(root, ".env"))) {
  for (const line of readFileSync(join(root, ".env"), "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.+?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
const key = process.env.COINGECKO_API_KEY;
const headers = { accept: "application/json" };
if (key && !key.includes("your-")) headers["x-cg-demo-api-key"] = key;
const BASE = "https://api.coingecko.com/api/v3";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(path) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await fetch(BASE + path, { headers });
    if (r.ok) return r.json();
    if (r.status === 429) { console.log("rate-limited, waiting…"); await sleep(20000); continue; }
    throw new Error(`${path} -> ${r.status}`);
  }
  throw new Error(`${path} -> rate limited`);
}

const snapshot = { fetched_at: new Date().toISOString(), source: "CoinGecko API" };
snapshot.markets = await get("/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=100&page=1&sparkline=true&price_change_percentage=1h,24h,7d,30d");
console.log("markets:", snapshot.markets.length); await sleep(3000);
snapshot.categories = await get("/coins/categories");
console.log("categories:", snapshot.categories.length); await sleep(3000);
snapshot.trending = (await get("/search/trending")).coins || [];
console.log("trending:", snapshot.trending.length); await sleep(3000);
snapshot.global = (await get("/global")).data;
console.log("global ok"); await sleep(3000);
try {
  snapshot.pools = (await get("/onchain/networks/solana/trending_pools")).data || [];
  console.log("pools:", snapshot.pools.length);
} catch (e) { console.log("pools unavailable on this plan:", e.message); snapshot.pools = []; }

await mkdir(join(root, "public", "data"), { recursive: true });
await writeFile(join(root, "public", "data", "snapshot.json"), JSON.stringify(snapshot));
console.log("wrote public/data/snapshot.json at", snapshot.fetched_at);
