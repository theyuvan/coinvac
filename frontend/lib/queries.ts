import { useQuery } from '@tanstack/react-query'
import { LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js'
import {
  GuardStatus,
  configPda,
  decodeConfig,
  fetchGuard,
  fetchGuards,
  fetchRelays,
  setupWarnings,
  type GuardAccount,
} from '@failsafe/core'
import { PROGRAM } from './config'
import { cg, connection, proxyHealthy } from './services'
import { prefs } from './storage'
import type { Fiat } from './fiat'

const TOKEN_PROGRAM = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA')

/** Backend readiness: proxy, program, registry. Drives the empty/error states. */
export function useBackendStatus() {
  return useQuery({
    queryKey: ['backend'],
    queryFn: async () => {
      const proxy = await proxyHealthy()
      if (!proxy) return { proxy, program: false, registry: false, relays: 0 }
      const [prog, cfg] = await Promise.all([
        connection.getAccountInfo(PROGRAM).catch(() => null),
        connection.getAccountInfo(configPda(PROGRAM)).catch(() => null),
      ])
      const c = cfg ? decodeConfig(cfg.data) : null
      return { proxy, program: !!prog?.executable, registry: !!c, relays: c?.relayCount ?? 0 }
    },
    refetchInterval: 30_000,
  })
}

export function useGuards(owner: PublicKey | null) {
  return useQuery({
    queryKey: ['guards', owner?.toBase58()],
    enabled: !!owner,
    queryFn: async () => {
      const gs = await fetchGuards(connection, { owner: owner!, programId: PROGRAM })
      const rank = (g: GuardAccount) => (g.status === GuardStatus.Active ? 0 : g.status === GuardStatus.Rescued ? 1 : 2)
      return gs.sort((a, b) => rank(a) - rank(b) || b.createdAt - a.createdAt)
    },
    refetchInterval: 10_000,
  })
}

export function useGuard(address: string | undefined) {
  return useQuery({
    queryKey: ['guard', address],
    enabled: !!address,
    queryFn: () => fetchGuard(connection, new PublicKey(address!)),
    refetchInterval: 5_000,
  })
}

export interface TokenHolding {
  account: PublicKey
  mint: PublicKey
  amount: bigint
  ui: number
  decimals: number
  delegate?: string
}

export function useHoldings(owner: PublicKey | null) {
  return useQuery({
    queryKey: ['holdings', owner?.toBase58()],
    enabled: !!owner,
    queryFn: async (): Promise<{ sol: number; tokens: TokenHolding[] }> => {
      const [lamports, res] = await Promise.all([
        connection.getBalance(owner!),
        connection.getParsedTokenAccountsByOwner(owner!, { programId: TOKEN_PROGRAM }),
      ])
      const tokens = res.value.map((a) => {
        const info = a.account.data.parsed.info
        return {
          account: a.pubkey,
          mint: new PublicKey(info.mint),
          amount: BigInt(info.tokenAmount.amount),
          ui: Number(info.tokenAmount.uiAmount ?? 0),
          decimals: info.tokenAmount.decimals as number,
          delegate: info.delegate as string | undefined,
        }
      })
      return { sol: lamports / LAMPORTS_PER_SOL, tokens: tokens.filter((t) => t.amount > 0n) }
    },
    refetchInterval: 15_000,
  })
}

export function useMintDecimals(mint: PublicKey | undefined) {
  return useQuery({
    queryKey: ['decimals', mint?.toBase58()],
    enabled: !!mint,
    staleTime: Infinity,
    queryFn: async () => {
      const r = await connection.getParsedAccountInfo(mint!)
      return ((r.value?.data as any)?.parsed?.info?.decimals as number) ?? 6
    },
  })
}

/** Live CoinGecko figures behind a guard's trigger (the proof shown beside it). */
export function useWatchedToken(mint: string | undefined) {
  return useQuery({
    queryKey: ['watched', mint],
    enabled: !!mint,
    refetchInterval: 20_000,
    queryFn: async () => {
      const [token, prices] = await Promise.all([cg.token(mint!), cg.prices([mint!]).catch(() => ({}) as any)])
      return { ...token, change24h: (prices[mint!]?.change24h ?? null) as number | null, fetchedAt: Date.now() }
    },
  })
}

/** Token lookup for the guard setup and Ask screens, with plain-language warnings. */
export function useTokenLookup(query: string) {
  return useQuery({
    queryKey: ['lookup', query.trim().toLowerCase()],
    enabled: query.trim().length >= 2,
    staleTime: 60_000,
    queryFn: async () => {
      const address = await cg.resolve(query)
      if (!address) return null
      const [token, info] = await Promise.all([cg.token(address), cg.tokenInfo(address).catch(() => null)])
      return { address, token, info, warnings: setupWarnings(info, token.reserveUsd) }
    },
  })
}

/** USD -> selected fiat rate, from USDC's CoinGecko price in that fiat. */
export function useFiatRate(fiat: Fiat) {
  return useQuery({
    queryKey: ['fiat', fiat],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      if (fiat === 'usd') return 1
      const r = await cg.fiat(['usd-coin'], [fiat])
      return r['usd-coin']?.[fiat] ?? 1
    },
  })
}

/** Registered relays (cached for offline SMS kill switch). */
export function useRelays() {
  return useQuery({
    queryKey: ['relays'],
    refetchInterval: 60_000,
    queryFn: async () => {
      const rs = await fetchRelays(connection, PROGRAM)
      const numbers = rs.map((r) => r.smsNumber).filter(Boolean)
      await prefs.set('relayNumbers', JSON.stringify(numbers))
      await prefs.set('relayKeys', JSON.stringify(rs.map((r) => r.authority.toBase58())))
      return rs
    },
  })
}

export async function cachedRelayNumbers(): Promise<string[]> {
  return JSON.parse((await prefs.get('relayNumbers')) ?? '[]')
}

export type ChartRange = '1H' | '1D' | '7D' | '30D'
const RANGES: Record<ChartRange, { tf: 'minute' | 'hour' | 'day'; agg: number; limit: number; refresh: number }> = {
  '1H': { tf: 'minute', agg: 1, limit: 60, refresh: 30_000 },
  '1D': { tf: 'minute', agg: 15, limit: 96, refresh: 60_000 },
  '7D': { tf: 'hour', agg: 4, limit: 42, refresh: 5 * 60_000 },
  '30D': { tf: 'day', agg: 1, limit: 30, refresh: 15 * 60_000 },
}

/** Closing prices (USD, oldest first) of a token's top pool, from CoinGecko OHLCV. */
export function usePriceSeries(pool: string | null | undefined, range: ChartRange = '1D') {
  const r = RANGES[range]
  return useQuery({
    queryKey: ['series', pool, range],
    enabled: !!pool,
    staleTime: r.refresh,
    refetchInterval: r.refresh,
    queryFn: async () => {
      const rows = await cg.ohlcv(pool!, r.tf, r.agg, r.limit)
      const pts = rows.map((o) => ({ t: o[0] * 1000, v: o[4] })).sort((a, b) => a.t - b.t)
      return { points: pts, fetchedAt: Date.now() }
    },
  })
}

export const SOL_MINT = 'So11111111111111111111111111111111111111112'
export const SOL_LOGO = 'https://coin-images.coingecko.com/coins/images/4128/large/solana.png'

export interface PortfolioLine {
  key: string
  mint: string
  symbol: string
  logo: string | null
  amount: number
  usd: number | null
  change24h: number | null
  guarded: boolean
}

/**
 * The wallet as a portfolio: SOL and every token, valued with CoinGecko prices.
 * Devnet test tokens have no market price; they are listed but left out of the total.
 */
export function usePortfolio(owner: PublicKey | null, guardedMints: Set<string>) {
  const holdings = useHoldings(owner)
  const mints = [SOL_MINT, ...new Set((holdings.data?.tokens ?? []).map((t) => t.mint.toBase58()))].sort()
  const market = useQuery({
    queryKey: ['portfolio-market', mints.join(',')],
    enabled: !!holdings.data,
    refetchInterval: 30_000,
    queryFn: async () => {
      const prices = await cg.prices(mints).catch(() => ({}) as Awaited<ReturnType<typeof cg.prices>>)
      const meta = await Promise.all(
        mints.map((m) =>
          cg
            .token(m)
            .then((t) => [m, { symbol: t.symbol, logo: t.imageUrl }] as const)
            .catch(() => [m, null] as const),
        ),
      )
      return { prices, meta: new Map(meta), at: Date.now() }
    },
  })

  const lines: PortfolioLine[] = []
  if (holdings.data) {
    const p = market.data?.prices[SOL_MINT]
    lines.push({
      key: 'sol',
      mint: SOL_MINT,
      symbol: 'SOL',
      logo: SOL_LOGO,
      amount: holdings.data.sol,
      usd: p?.usd != null ? p.usd * holdings.data.sol : null,
      change24h: p?.change24h ?? null,
      guarded: false,
    })
    for (const t of holdings.data.tokens) {
      const m = t.mint.toBase58()
      const price = market.data?.prices[m]
      const meta = market.data?.meta.get(m)
      lines.push({
        key: t.account.toBase58(),
        mint: m,
        symbol: meta?.symbol?.toUpperCase() ?? `${m.slice(0, 4)}…`,
        logo: meta?.logo ?? null,
        amount: t.ui,
        usd: price?.usd != null ? price.usd * t.ui : null,
        change24h: price?.change24h ?? null,
        guarded: guardedMints.has(m),
      })
    }
  }
  const priced = lines.filter((l) => l.usd !== null)
  const total = priced.reduce((s, l) => s + (l.usd ?? 0), 0)
  const guardedUsd = priced.filter((l) => l.guarded).reduce((s, l) => s + (l.usd ?? 0), 0)
  // 24h change of the whole wallet, weighted by today's value.
  const before = priced.reduce((s, l) => s + (l.usd ?? 0) / (1 + (l.change24h ?? 0) / 100), 0)
  return {
    holdings,
    market,
    lines: lines.sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1)),
    total: holdings.data && market.data ? total : null,
    change24h: before > 0 ? (total / before - 1) * 100 : null,
    guardedUsd,
    unpriced: lines.length - priced.length,
  }
}

/** Latest transactions that touched the wallet (any program), newest first. */
export function useActivity(owner: PublicKey | null, limit = 8) {
  return useQuery({
    queryKey: ['activity', owner?.toBase58(), limit],
    enabled: !!owner,
    refetchInterval: 30_000,
    queryFn: () => connection.getSignaturesForAddress(owner!, { limit }),
  })
}
