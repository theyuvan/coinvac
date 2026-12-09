/**
 * Ask: a one-SMS token health report from CoinGecko data, e.g.
 *   BONK $0.000021 -8% | Liq $42M | Top10 61% | Mint OFF Freeze OFF | LP pull 2h ago | Data: CoinGecko
 */
import { ATTRIBUTION, CoinGecko, type LiquidityEvent } from "./coingecko";
import { price, usd } from "./triggers";

export interface Report {
  address: string;
  symbol: string;
  text: string;
  warnings: string[];
}

const onOff = (v: string | null) => (v && v !== "no" && v !== "null" ? "ON" : "OFF");

function ago(ms: number): string {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}

export async function buildReport(cg: CoinGecko, query: string, now = Date.now()): Promise<Report | null> {
  const address = await cg.resolve(query);
  if (!address) return null;

  const [token, info, prices] = await Promise.all([
    cg.token(address),
    cg.tokenInfo(address).catch(() => null),
    cg.prices([address]).catch(() => ({} as Record<string, { usd: number | null; change24h: number | null }>)),
  ]);
  let lastPull: LiquidityEvent | undefined;
  if (token.topPool) {
    const ev = await cg.liquidityEvents(token.topPool, "remove", 1).catch(() => null);
    lastPull = ev?.[0];
  }

  const parts: string[] = [];
  const change = prices[address]?.change24h;
  const p = token.priceUsd !== null ? price(token.priceUsd) : "$?";
  parts.push(`${token.symbol.toUpperCase()} ${p}${change !== null && change !== undefined ? ` ${change >= 0 ? "+" : ""}${change.toFixed(0)}%` : ""}`);
  if (token.reserveUsd !== null) parts.push(`Liq ${usd(token.reserveUsd)}`);
  if (info?.top10Pct !== null && info?.top10Pct !== undefined) parts.push(`Top10 ${info.top10Pct.toFixed(0)}%`);
  if (info) parts.push(`Mint ${onOff(info.mintAuthority)} Freeze ${onOff(info.freezeAuthority)}`);
  if (lastPull) parts.push(`LP pull ${ago(now - lastPull.at)} ${usd(lastPull.volumeUsd)}`);

  const warnings = setupWarnings(info, token.reserveUsd);
  if (warnings.length) parts.push(`!${warnings[0]}`);
  parts.push(ATTRIBUTION);

  return { address, symbol: token.symbol, text: parts.join(" | "), warnings };
}

/** Plain-language warnings shown when setting a guard and in Ask reports. */
export function setupWarnings(
  info: { mintAuthority: string | null; freezeAuthority: string | null; top10Pct: number | null; isHoneypot: boolean | null } | null,
  reserveUsd: number | null
): string[] {
  const w: string[] = [];
  if (!info) return w;
  if (info.isHoneypot) w.push("Honeypot flagged");
  if (onOff(info.freezeAuthority) === "ON") w.push("Freeze authority ON: issuer can freeze your tokens");
  if (onOff(info.mintAuthority) === "ON") w.push("Mint authority ON: supply can be inflated");
  if ((info.top10Pct ?? 0) >= 50) w.push(`Top 10 hold ${info.top10Pct!.toFixed(0)}%`);
  if (reserveUsd !== null && reserveUsd < 10_000) w.push(`Thin liquidity ${usd(reserveUsd)}`);
  return w;
}
