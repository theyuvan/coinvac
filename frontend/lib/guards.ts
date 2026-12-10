/** Plain words for guards: trigger sentences, status words, short addresses. */
import { GuardStatus, TriggerKind, price, usd, type GuardAccount } from '@failsafe/core'
import { useCallback, useEffect, useState } from 'react'
import { formatFiat } from './fiat'
import { useFiatRate } from './queries'
import { useSettings } from './settings'

export type StatusWord = 'WATCH' | 'ARMED' | 'MOVED' | 'OFF'

export const short = (a: { toBase58(): string } | string, n = 4) => {
  const s = typeof a === 'string' ? a : a.toBase58()
  return `${s.slice(0, n)}…${s.slice(-n)}`
}

export function windowLabel(secs: number): string {
  if (secs < 3600) return `${Math.round(secs / 60)} min`
  if (secs < 86400) return `${Math.round(secs / 3600)} h`
  return `${Math.round(secs / 86400)} d`
}

export const TRIGGERS: {
  kind: TriggerKind
  name: string
  icon: 'water-off-outline' | 'account-group-outline' | 'trending-down' | 'swap-vertical'
  what: string
}[] = [
  { kind: TriggerKind.LiquidityPull, name: 'Liquidity pull', icon: 'water-off-outline', what: 'Pool liquidity falls' },
  { kind: TriggerKind.PriceDrop, name: 'Price drop', icon: 'trending-down', what: 'Price falls' },
  { kind: TriggerKind.HolderDump, name: 'Holder dump', icon: 'account-group-outline', what: 'Top holders sell' },
  { kind: TriggerKind.PriceMove, name: 'Price swing', icon: 'swap-vertical', what: 'Price moves either way' },
]
export const triggerMeta = (k: TriggerKind) => TRIGGERS.find((t) => t.kind === k) ?? TRIGGERS[0]

/** "Liquidity falls 50% within 1 h" */
export function triggerSentence(kind: TriggerKind, bps: number, windowSecs: number): string {
  const pct = `${(bps / 100).toFixed(bps % 100 ? 1 : 0)}%`
  const w = windowLabel(windowSecs)
  switch (kind) {
    case TriggerKind.LiquidityPull:
      return `Liquidity falls ${pct} within ${w}`
    case TriggerKind.HolderDump:
      return `Top holders sell ${pct} within ${w}`
    case TriggerKind.PriceDrop:
      return `Price falls ${pct} within ${w}`
    case TriggerKind.PriceMove:
      return `Price moves ${pct} within ${w}`
  }
}

export function statusWord(g: GuardAccount, armed: boolean): StatusWord {
  if (g.status === GuardStatus.Rescued) return 'MOVED'
  if (g.status === GuardStatus.Cancelled) return 'OFF'
  return armed ? 'ARMED' : 'WATCH'
}

export interface Proof {
  priceUsd: number | null
  reserveUsd: number | null
  change24h: number | null
}

/** The CoinGecko figure that proves (or clears) a trigger, in USD as CoinGecko reports it. */
export function proofLine(kind: TriggerKind, t: Proof | undefined): string {
  if (!t) return 'Checking CoinGecko…'
  const chg = t.change24h !== null ? ` ${t.change24h >= 0 ? '+' : '−'}${Math.abs(t.change24h).toFixed(1)}% 24h` : ''
  if (kind === TriggerKind.LiquidityPull)
    return t.reserveUsd !== null ? `Liq ${usd(t.reserveUsd)}` : 'Liquidity not reported'
  return t.priceUsd !== null ? `${price(t.priceUsd)}${chg}` : 'Price not reported'
}

export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

export function startedAt(unixSecs: number): string {
  const d = new Date(unixSecs * 1000)
  const today = new Date().toDateString() === d.toDateString()
  return today
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
    : d.toLocaleDateString([], { day: '2-digit', month: 'short' }).toUpperCase()
}

/** Wall clock that ticks each second while `active` (for countdowns). */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [active])
  return now
}

/** USD (CoinGecko) to the user's currency. */
export function useMoney() {
  const { fiat } = useSettings()
  const { data: rate } = useFiatRate(fiat)
  return useCallback(
    (v: number | null | undefined, compact = false) =>
      v === null || v === undefined ? '—' : formatFiat(v * (rate ?? (fiat === 'usd' ? 1 : NaN)), fiat, compact),
    [rate, fiat],
  )
}

/**
 * Where the guard's fall line sits on a price chart: for a price drop, the
 * threshold below the latest price. Other triggers do not read price, so none.
 */
export function fallFloor(kind: TriggerKind, bps: number, lastPrice: number | null | undefined): number | null {
  if (kind !== TriggerKind.PriceDrop || !lastPrice) return null
  return lastPrice * (1 - bps / 10_000)
}

/** State colour for a status word. */
export function statusTone(word: StatusWord): string {
  return word === 'ARMED' ? '#FF6A2B' : word === 'MOVED' ? '#5CD08B' : word === 'OFF' ? '#748391' : '#7FC8EA'
}

export const statusLabel: Record<StatusWord, string> = { WATCH: 'Watching', ARMED: 'Armed', MOVED: 'Moved', OFF: 'Off' }
