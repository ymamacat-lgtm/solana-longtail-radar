# 📡 LongTail Radar — Solana Narrative & Momentum Analytics

**What is actually moving in the Solana long tail — and what does it mean?**

LongTail Radar turns raw CoinGecko market data into readable insight about the
Solana ecosystem: which narratives are gaining share, where momentum is
building or exhausting, which tokens are quietly churning under a flat price,
and a one-click **auto-written Daily Brief** you can drop into a newsletter,
thread or channel post. It was built during the Superteam Earn **Long Tail**
hackathon (Analytics, Data & Media track, sponsored by CoinGecko).

![Dashboard](docs/screenshot-dashboard.png)

## Why it exists

Solana has thousands of tokens; nobody can watch them all, and a price table
alone doesn't tell you a story. The people who write about Solana — newsletter
authors, thread writers, community managers, researchers — need the *so what*
fast: is this move broad or one token carrying the tape? Is capital rotating
into meme, DePIN, tokenized stocks? Is that volume spike accumulation or
distribution? LongTail Radar answers those questions from live data, shows the
numbers behind every claim, and writes the first draft of the daily recap.

## Features

- **Radar signals** — auto-generated, plain-English insights with the evidence
  attached: market breadth, SOL's share of the ecosystem, highest-churn token,
  quiet-accumulation candidates (heavy volume, flat price), overextended 7d
  runners, deep-drawdown bounces, and the leading/lagging narrative.
- **Narrative rotation** — Solana sectors (Solana Meme, Pump.fun, BONK.fun,
  tokenized stocks/xStocks, DePIN, AI Agents, Believe.app, BagsApp,
  Token-2022, Liquid Staking) by market cap, 24h change, volume and share of
  the tracked ecosystem.
- **Long-tail table** — top 100 Solana-ecosystem tokens with search, filters
  (gainers/losers/high-turnover/watchlist), sorting, 1h/24h/7d changes,
  7-day sparklines, **turnover** (24h volume ÷ market cap) and a transparent
  **momentum score** (formula below). Stablecoins are hidden by default —
  they top the category by market cap but carry no momentum signal.
- **Token detail** — 7d/30d/90d price chart, ATH distance, supply, and the
  token's **Solana mint address** with Solscan / Solana Explorer links, so
  readers can verify the real mint before trusting a name.
- **Trending** — CoinGecko trending searches and, when the API plan allows,
  trending Solana onchain DEX pools.
- **Daily Brief generator** — one click produces a dated, sourced Markdown
  recap (SOL, narrative of the day, signals, top gainers/losers) with
  copy-to-clipboard and download.
- **Watchlist** — star tokens; stored locally in the browser.
- **Honest fallback** — if the live API is unreachable or rate-limited, the
  app serves a timestamped snapshot of real CoinGecko data and labels it as
  cached on screen. Numbers are never fabricated.

| Radar signals & narratives | Token detail with Solana mint |
|---|---|
| ![Signals](docs/screenshot-signals.png) | ![Token detail](docs/screenshot-detail.png) |

![Daily Brief](docs/screenshot-brief.png)

## How CoinGecko API is used

CoinGecko data is the product — every number on screen comes from it.
All calls go through a small **server-side proxy** (`netlify/functions/cg.mjs`)
so the API key never reaches the browser; only an allow-list of read-only
endpoints is proxied, with a short shared cache to protect the free Demo
quota (10,000 credits/month).

| Endpoint | Used for |
|---|---|
| `GET /coins/markets?category=solana-ecosystem&sparkline=true&price_change_percentage=1h,24h,7d,30d` | Token table, KPIs, breadth, gainers/losers, turnover, momentum, signals |
| `GET /coins/categories` | Narrative rotation (sector market caps, 24h change, volume) |
| `GET /search/trending` | Trending searches panel |
| `GET /global` | Global market cap, BTC/ETH dominance |
| `GET /coins/{id}/market_chart` | Token detail charts (7d/30d/90d) |
| `GET /coins/{id}` | Solana mint address (`platforms.solana`) for explorer links |
| `GET /onchain/networks/solana/trending_pools` | Trending Solana DEX pools (when plan allows; UI degrades gracefully) |

Attribution: "Data by CoinGecko" is shown in the header status, table caption,
token detail and footer, per the CoinGecko attribution guide.

**Momentum score** (transparent, no black box):

```
trend    = 0.45·tanh(24h%/12) + 0.30·tanh(7d%/30) + 0.25·tanh(1h%/4)
churn    = min(turnover, 1) · 0.25 · sign(24h%)
momentum = round((trend + churn) · 100)        // roughly −100…+100
```

`tanh` damping stops one parabolic token from making every other score
meaningless; the churn term surfaces tokens whose float is turning over fast.

## How Solana is used

- The entire dataset is the **Solana ecosystem** (CoinGecko's
  `solana-ecosystem` category) and Solana-native narratives (Pump.fun,
  BONK.fun, Believe.app, BagsApp, Token-2022, xStocks…).
- Every token detail shows its **Solana mint address** (from CoinGecko
  `platforms.solana`) with one-click **Solscan** and **Solana Explorer**
  verification links — an anti-scam feature for readers, since name-clone
  tokens are rampant in the long tail.
- Trending **Solana onchain DEX pools** via CoinGecko's onchain endpoints
  (network id `solana`) when the API plan includes them.
- No wallet connection, no transactions, no custody — read-only analytics,
  safe for anyone to open.

## Run it locally

Requires Node ≥ 18. No dependencies to install.

```bash
git clone https://github.com/ymamacat-lgtm/solana-longtail-radar.git
cd solana-longtail-radar
cp .env.example .env        # add your free CoinGecko Demo API key
npm run dev                 # http://localhost:4173
```

Get a free Demo key at <https://www.coingecko.com/en/api>. Without a key the
app still runs (keyless public limits, plus the cached snapshot fallback).

Refresh the fallback snapshot with real current data:

```bash
npm run snapshot            # rewrites public/data/snapshot.json
```

## Deploy

The repo is Netlify-ready (`netlify.toml` included): publish directory
`public/`, functions in `netlify/functions/`. Set one environment variable:

```
COINGECKO_API_KEY=<your key>     # optional: COINGECKO_PLAN=pro for paid keys
```

## Project structure

```
public/                 static frontend (vanilla JS, no build step)
  index.html  style.css  app.js
  data/snapshot.json    timestamped real-data fallback
netlify/functions/cg.mjs  server-side CoinGecko proxy (key stays server-side)
scripts/dev-server.mjs    zero-dependency local server (same proxy)
scripts/fetch-snapshot.mjs  regenerates the fallback snapshot
docs/                   screenshots
```

## Notes & limitations

- Category market caps overlap (a token can sit in several narratives), so
  sector shares are indicative, not additive.
- The `solana-ecosystem` category reports a null market cap on the API, so
  narrative share uses the tracked top-100 ecosystem total (ex-stablecoins)
  as its denominator.
- Onchain trending pools require a plan that includes onchain endpoints;
  on the free Demo plan the panel explains itself instead of erroring.
- Analytics, not financial advice.

## License

MIT — see [LICENSE](LICENSE). Market data © CoinGecko.
