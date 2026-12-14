// Server-side CoinGecko proxy.
//
// The CoinGecko API key lives ONLY in the COINGECKO_API_KEY environment
// variable (Netlify site env / local .env) and never reaches the browser.
// Only an allow-list of read-only endpoints the dashboard needs is proxied,
// which also keeps the free Demo-plan quota from being burned by abuse.

const ALLOWED = [
  /^\/coins\/markets(\?.*)?$/,
  /^\/coins\/categories(\?.*)?$/,
  /^\/coins\/[a-z0-9-]+\/market_chart(\?.*)?$/,
  /^\/coins\/[a-z0-9-]+(\?.*)?$/,
  /^\/search\/trending$/,
  /^\/global$/,
  /^\/onchain\/networks\/solana\/trending_pools(\?.*)?$/,
];

export default async (req) => {
  const url = new URL(req.url);
  const path = url.searchParams.get("path") || "";
  if (!ALLOWED.some((re) => re.test(path))) {
    return Response.json({ error: "endpoint not allowed" }, { status: 403 });
  }
  const key = process.env.COINGECKO_API_KEY;
  const headers = { accept: "application/json" };
  // Demo keys use x-cg-demo-api-key; paid keys use x-cg-pro-api-key and the
  // pro host. Set COINGECKO_PLAN=pro if you upgrade — no code change needed.
  const pro = process.env.COINGECKO_PLAN === "pro";
  if (key) headers[pro ? "x-cg-pro-api-key" : "x-cg-demo-api-key"] = key;
  const host = pro ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";

  try {
    let upstream = await fetch(host + path, { headers });
    if (upstream.status === 429) {           // one polite retry on rate limit
      await new Promise((r) => setTimeout(r, 2500));
      upstream = await fetch(host + path, { headers });
    }
    const body = await upstream.text();
    return new Response(body, {
      status: upstream.status,
      headers: {
        "content-type": "application/json",
        // Short shared cache: a room full of judges refreshing still costs
        // the Demo quota only ~1 call/minute per endpoint.
        "cache-control": upstream.ok ? "public, max-age=60, s-maxage=120" : "no-store",
      },
    });
  } catch {
    return Response.json({ error: "upstream unreachable" }, { status: 502 });
  }
};
