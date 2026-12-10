/**
 * CoinGecko client. It always talks to the Failsafe proxy (never to CoinGecko
 * directly), so no API key exists outside the proxy.
 * Every value shown to a person must carry ATTRIBUTION.
 */
export const ATTRIBUTION = "Data: CoinGecko";
export const NETWORK = "solana";

export interface TokenData {
  address: string;
  name: string;
  symbol: string;
  priceUsd: number | null;
  reserveUsd: number | null;
  fdvUsd: number | null;
  volume24hUsd: number | null;
  topPool: string | null;
  lastTradeAt: string | null;
  imageUrl: string | null;
}

export interface TokenInfo {
  mintAuthority: string | null;
  freezeAuthority: string | null;
  holdersCount: number | null;
  top10Pct: number | null;
  gtScore: number | null;
  isHoneypot: boolean | null;
}

export interface Holder {
  rank: number;
  address: string;
  amount: number;
  pct: number;
}

export interface LiquidityEvent {
  kind: "add" | "remove";
  txHash: string;
  at: number; // ms
  volumeUsd: number;
}

export interface PoolSummary {
  address: string;
  name: string;
  reserveUsd: number;
  priceChange24hPct: number | null;
  createdAt: string | null;
}

export class CoinGeckoError extends Error {
  constructor(public status: number, public path: string, body: string) {
    super(`CoinGecko ${status} on ${path}: ${body.slice(0, 200)}`);
  }
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

type Fetch = typeof fetch;

export class CoinGecko {
  /** @param proxyBase e.g. https://failsafe-proxy.<you>.workers.dev */
  constructor(private proxyBase: string, private fetchImpl: Fetch = fetch) {
    this.proxyBase = proxyBase.replace(/\/+$/, "");
  }

  async get<T = any>(path: string, query: Record<string, string | number | boolean | undefined> = {}): Promise<T> {
    const qs = Object.entries(query)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
      .join("&");
    const url = `${this.proxyBase}/cg${path}${qs ? `?${qs}` : ""}`;
    const res = await this.fetchImpl(url, { headers: { accept: "application/json" } });
    const text = await res.text();
    if (!res.ok) throw new CoinGeckoError(res.status, path, text);
    return JSON.parse(text) as T;
  }

  /** Price, total liquidity across pools and the top pool. */
  async token(address: string): Promise<TokenData> {
    const j = await this.get(`/onchain/networks/${NETWORK}/tokens/${address}`, { include: "top_pools" });
    const a = j.data.attributes;
    const pools: any[] = j.included ?? [];
    pools.sort((x, y) => (num(y.attributes?.reserve_in_usd) ?? 0) - (num(x.attributes?.reserve_in_usd) ?? 0));
    const firstRel = j.data.relationships?.top_pools?.data?.[0]?.id as string | undefined;
    return {
      address,
      name: a.name,
      symbol: a.symbol,
      priceUsd: num(a.price_usd),
      reserveUsd: num(a.total_reserve_in_usd),
      fdvUsd: num(a.fdv_usd),
      volume24hUsd: num(a.volume_usd?.h24),
      topPool: pools[0]?.attributes?.address ?? (firstRel ? firstRel.replace(/^solana_/, "") : null),
      lastTradeAt: a.last_trade_timestamp ?? null,
      imageUrl: a.image_url && a.image_url !== "missing.png" ? a.image_url : null,
    };
  }

  /** Mint/freeze authority and holder concentration (setup warnings, Ask report). */
  async tokenInfo(address: string): Promise<TokenInfo> {
    const j = await this.get(`/onchain/networks/${NETWORK}/tokens/${address}/info`);
    const a = j.data.attributes;
    return {
      mintAuthority: a.mint_authority ?? null,
      freezeAuthority: a.freeze_authority ?? null,
      holdersCount: num(a.holders?.count),
      top10Pct: num(a.holders?.distribution_percentage?.top_10),
      gtScore: num(a.gt_score),
      isHoneypot: typeof a.is_honeypot === "boolean" ? a.is_honeypot : null,
    };
  }

  async topHolders(address: string, holders: number | "max" = 40): Promise<Holder[]> {
    const j = await this.get(`/onchain/networks/${NETWORK}/tokens/${address}/top_holders`, { holders });
    return (j.data.attributes.holders as any[]).map((h) => ({
      rank: h.rank,
      address: h.address,
      amount: num(h.amount) ?? 0,
      pct: num(h.percentage) ?? 0,
    }));
  }

  async pools(address: string): Promise<PoolSummary[]> {
    const j = await this.get(`/onchain/networks/${NETWORK}/tokens/${address}/pools`);
    return (j.data as any[]).map((p) => ({
      address: p.attributes.address,
      name: p.attributes.name,
      reserveUsd: num(p.attributes.reserve_in_usd) ?? 0,
      priceChange24hPct: num(p.attributes.price_change_percentage?.h24),
      createdAt: p.attributes.pool_created_at ?? null,
    }));
  }

  /**
   * Liquidity add/remove events. Only Solana PumpSwap and Meteora DAMM v2 pools are
   * covered; other pools answer 400, which we report as "unsupported" (null).
   */
  async liquidityEvents(pool: string, kind?: "add" | "remove", perPage = 50): Promise<LiquidityEvent[] | null> {
    try {
      const j = await this.get(`/onchain/networks/${NETWORK}/pools/${pool}/liquidity_events`, {
        kind,
        per_page: perPage,
      });
      return (j.data as any[]).map((e) => ({
        kind: e.attributes.kind,
        txHash: e.attributes.tx_hash,
        at: Date.parse(e.attributes.block_timestamp),
        volumeUsd: num(e.attributes.volume_in_usd) ?? 0,
      }));
    } catch (e) {
      if (e instanceof CoinGeckoError && e.status === 400) return null;
      throw e;
    }
  }

  /** Prices + 24h change for up to 100 Solana token addresses in one call. */
  async prices(addresses: string[]): Promise<Record<string, { usd: number | null; change24h: number | null }>> {
    if (addresses.length === 0) return {};
    const j = await this.get(`/onchain/simple/networks/${NETWORK}/token_price/${addresses.join(",")}`, {
      include_24hr_price_change: true,
    });
    const a = j.data.attributes;
    const out: Record<string, { usd: number | null; change24h: number | null }> = {};
    for (const addr of Object.keys(a.token_prices ?? {})) {
      out[addr] = { usd: num(a.token_prices[addr]), change24h: num(a.h24_price_change_percentage?.[addr]) };
    }
    return out;
  }

  /** [timestamp, open, high, low, close, volume][] newest first. */
  async ohlcv(pool: string, timeframe: "day" | "hour" | "minute" = "minute", aggregate = 1, limit = 60) {
    const j = await this.get(`/onchain/networks/${NETWORK}/pools/${pool}/ohlcv/${timeframe}`, { aggregate, limit });
    return j.data.attributes.ohlcv_list as [number, number, number, number, number, number][];
  }

  /** Fiat values for alerts (e.g. SOL in INR). */
  async fiat(ids: string[], vs: string[] = ["usd", "inr"]): Promise<Record<string, Record<string, number>>> {
    return this.get(`/simple/price`, { ids: ids.join(","), vs_currencies: vs.join(",") });
  }

  /** Resolve a ticker typed in an SMS ("BONK") to a Solana token address. */
  async resolve(query: string): Promise<string | null> {
    const q = query.trim();
    if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(q)) return q;
    const j = await this.get(`/onchain/search/pools`, { query: q, network: NETWORK, include: "base_token" });
    const sym = q.toLowerCase();
    const tokens: any[] = (j.included ?? []).filter((t: any) => t.type === "token");
    const exact = tokens.find((t) => String(t.attributes?.symbol).toLowerCase() === sym);
    const hit = exact ?? tokens[0];
    if (hit?.attributes?.address) return hit.attributes.address;
    const pool = (j.data ?? [])[0];
    const baseId: string | undefined = pool?.relationships?.base_token?.data?.id;
    return baseId ? baseId.replace(/^solana_/, "") : null;
  }
}
