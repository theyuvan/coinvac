/**
 * Trigger logic: pure functions over CoinGecko snapshots, so they can be unit
 * tested and behave identically on every relay.
 */
import { TriggerKind } from "./program";
import type { Holder, LiquidityEvent } from "./coingecko";

export interface Snapshot {
  at: number; // ms
  priceUsd: number | null;
  reserveUsd: number | null;
  holders?: Holder[];
  /** Remove events on the top pool, if CoinGecko covers that pool. */
  removals?: LiquidityEvent[] | null;
}

export interface GuardRule {
  triggerKind: TriggerKind;
  thresholdBps: number;
  windowSecs: number;
}

export interface Verdict {
  fire: boolean;
  /** Onchain reason_code: 1 liquidity, 2 holder dump, 3 price drop, 4 price move. */
  reasonCode: number;
  /** Short, human, fits in an SMS. */
  reason: string;
  /** Observed size of the move, percent. */
  observedPct: number;
}

const NO: Verdict = { fire: false, reasonCode: 0, reason: "", observedPct: 0 };

export const REASON = { LIQUIDITY: 1, HOLDER: 2, PRICE_DROP: 3, PRICE_MOVE: 4 } as const;

/** Samples within the guard's window, oldest first, including the latest. */
export function inWindow(history: Snapshot[], windowSecs: number, now: number): Snapshot[] {
  const from = now - windowSecs * 1000;
  return history.filter((s) => s.at >= from).sort((a, b) => a.at - b.at);
}

export function evaluate(rule: GuardRule, history: Snapshot[], now = Date.now(), symbol = "token"): Verdict {
  const win = inWindow(history, rule.windowSecs, now);
  if (win.length === 0) return NO;
  const latest = win[win.length - 1];
  const thresholdPct = rule.thresholdBps / 100;

  switch (rule.triggerKind) {
    case TriggerKind.LiquidityPull:
      return liquidityPull(win, latest, thresholdPct, now, rule.windowSecs, symbol);
    case TriggerKind.HolderDump:
      return holderDump(win, latest, thresholdPct, symbol);
    case TriggerKind.PriceDrop:
      return priceMove(win, latest, thresholdPct, symbol, false);
    case TriggerKind.PriceMove:
      return priceMove(win, latest, thresholdPct, symbol, true);
    default:
      return NO;
  }
}

function liquidityPull(
  win: Snapshot[],
  latest: Snapshot,
  thresholdPct: number,
  now: number,
  windowSecs: number,
  symbol: string
): Verdict {
  // 1) Reserve drop from the window's peak.
  const reserves = win.map((s) => s.reserveUsd).filter((v): v is number => v !== null && v > 0);
  const cur = latest.reserveUsd;
  if (reserves.length >= 2 && cur !== null) {
    const peak = Math.max(...reserves);
    const drop = ((peak - cur) / peak) * 100;
    if (drop >= thresholdPct) {
      return {
        fire: true,
        reasonCode: REASON.LIQUIDITY,
        reason: `Liquidity pulled on ${symbol}: -${drop.toFixed(0)}% (${usd(peak)} -> ${usd(cur)})`,
        observedPct: drop,
      };
    }
  }
  // 2) Explicit remove-liquidity events (faster than reserve aggregates, where covered).
  const removed = (latest.removals ?? [])
    .filter((e) => e.kind === "remove" && e.at >= now - windowSecs * 1000)
    .reduce((s, e) => s + e.volumeUsd, 0);
  if (removed > 0 && cur !== null) {
    const before = cur + removed;
    const pct = (removed / before) * 100;
    if (pct >= thresholdPct) {
      return {
        fire: true,
        reasonCode: REASON.LIQUIDITY,
        reason: `Liquidity pulled on ${symbol}: ${usd(removed)} removed (${pct.toFixed(0)}% of pool)`,
        observedPct: pct,
      };
    }
  }
  return NO;
}

function holderDump(win: Snapshot[], latest: Snapshot, thresholdPct: number, symbol: string): Verdict {
  const cur = latest.holders;
  if (!cur || cur.length === 0) return NO;
  const curPct = new Map(cur.map((h) => [h.address, h.pct]));
  // A holder that fell out of the list holds at most the smallest listed share.
  const floor = Math.min(...cur.map((h) => h.pct));
  let worst: { address: string; drop: number } | null = null;
  for (const snap of win.slice(0, -1)) {
    for (const h of snap.holders ?? []) {
      const now = curPct.get(h.address) ?? floor;
      const drop = h.pct - now;
      if (!worst || drop > worst.drop) worst = { address: h.address, drop };
    }
  }
  if (worst && worst.drop >= thresholdPct) {
    return {
      fire: true,
      reasonCode: REASON.HOLDER,
      reason: `Top holder dumping ${symbol}: ${short(worst.address)} sold ${worst.drop.toFixed(1)}% of supply`,
      observedPct: worst.drop,
    };
  }
  return NO;
}

function priceMove(win: Snapshot[], latest: Snapshot, thresholdPct: number, symbol: string, eitherWay: boolean): Verdict {
  const prices = win.map((s) => s.priceUsd).filter((v): v is number => v !== null && v > 0);
  const cur = latest.priceUsd;
  if (prices.length < 2 || cur === null || cur <= 0) return NO;
  const hi = Math.max(...prices);
  const lo = Math.min(...prices);
  const drop = ((hi - cur) / hi) * 100;
  const rise = ((cur - lo) / lo) * 100;
  if (drop >= thresholdPct) {
    return {
      fire: true,
      reasonCode: eitherWay ? REASON.PRICE_MOVE : REASON.PRICE_DROP,
      reason: `${symbol} price down ${drop.toFixed(drop < 1 ? 2 : 0)}% (${price(hi)} -> ${price(cur)})`,
      observedPct: drop,
    };
  }
  if (eitherWay && rise >= thresholdPct) {
    return {
      fire: true,
      reasonCode: REASON.PRICE_MOVE,
      reason: `${symbol} price up ${rise.toFixed(rise < 1 ? 2 : 0)}% (${price(lo)} -> ${price(cur)})`,
      observedPct: rise,
    };
  }
  return NO;
}

/** Which CoinGecko calls a guard needs on each poll. */
export function needs(kind: TriggerKind) {
  return {
    holders: kind === TriggerKind.HolderDump,
    removals: kind === TriggerKind.LiquidityPull,
  };
}

export function usd(v: number): string {
  if (v >= 1e9) return `$${(v / 1e9).toFixed(1)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(0)}K`;
  return `$${v.toFixed(0)}`;
}

export function price(v: number): string {
  if (v >= 1) return `$${v.toFixed(2)}`;
  // 2 significant digits for micro-caps: 0.0000213 -> $0.000021
  const digits = Math.max(2, 1 - Math.floor(Math.log10(v)));
  return `$${v.toFixed(Math.min(digits, 12))}`;
}

const short = (a: string) => `${a.slice(0, 4)}..${a.slice(-4)}`;
