import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { router } from 'expo-router'
import { useState } from 'react'
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { GuardStatus, type GuardAccount } from '@failsafe/core'
import { BackendNotices } from '@/components/backend-notices'
import { GuardRow } from '@/components/guard-row'
import { Contours, Mark, RidgeScene } from '@/components/ui/art'
import { CoinLogo, CountUp, Rise } from '@/components/ui/bits'
import { Attribution, BarPill, Notice, useSnack } from '@/components/ui/chrome'
import { ActionButton, Button, Section } from '@/components/ui/controls'
import { T } from '@/components/ui/text'
import { color, radius, space } from '@/components/ui/theme'
import { getTestFunds } from '@/lib/funds'
import { short, useMoney } from '@/lib/guards'
import { stopRescue } from '@/lib/killswitch'
import { useGuards, useHoldings, useWatchedToken, type TokenHolding } from '@/lib/queries'
import { useRelayState } from '@/lib/relay'
import { cg } from '@/lib/services'
import { humanError } from '@/lib/tx'

/** Value of active guards, from CoinGecko prices and the wallet's token decimals. */
function useProtectedUsd(guards: GuardAccount[] | undefined, decimals: Map<string, number>) {
  const active = (guards ?? []).filter((g) => g.status === GuardStatus.Active)
  const mints = [...new Set(active.map((g) => g.mint.toBase58()))].sort()
  const prices = useQuery({
    queryKey: ['prices', mints.join(',')],
    enabled: mints.length > 0,
    refetchInterval: 30_000,
    queryFn: () => cg.prices(mints),
  })
  if (!active.length) return { usd: 0, at: undefined }
  let usd = 0
  let known = false
  for (const g of active) {
    const p = prices.data?.[g.mint.toBase58()]?.usd
    if (p == null) continue
    known = true
    usd += (Number(g.amount) / 10 ** (decimals.get(g.mint.toBase58()) ?? 6)) * p
  }
  return { usd: known ? usd : null, at: prices.dataUpdatedAt || undefined }
}

/** A token in the wallet with no guard on it yet. */
function HoldingRow({ t, guarded, last }: { t: TokenHolding; guarded: boolean; last: boolean }) {
  const w = useWatchedToken(t.mint.toBase58())
  const money = useMoney()
  const sym = w.data?.symbol?.toUpperCase() ?? short(t.mint)
  const value = w.data?.priceUsd ? t.ui * w.data.priceUsd : null
  return (
    <View style={[styles.holding, !last && styles.hair]}>
      <CoinLogo uri={w.data?.imageUrl} symbol={sym} size={36} />
      <View style={{ flex: 1 }}>
        <T v="bodyStrong" numberOfLines={1}>
          {sym}
        </T>
        <T v="small" c={color.muted}>
          {t.ui.toLocaleString(undefined, { maximumFractionDigits: 4 })}
          {value !== null ? ` · ${money(value, true)}` : ''}
        </T>
      </View>
      {guarded ? (
        <T v="label" c={color.safe}>
          Guarded
        </T>
      ) : (
        <Button
          kind="tonal"
          label="Guard"
          icon="shield-plus-outline"
          onPress={() => router.push('/guard/new')}
          style={{ paddingHorizontal: space(2) }}
        />
      )}
    </View>
  )
}

export default function Board() {
  const { account } = useMobileWallet()
  const owner = account?.publicKey ?? null
  const guards = useGuards(owner)
  const holdings = useHoldings(owner)
  const relay = useRelayState()
  const money = useMoney()
  const snack = useSnack()
  const qc = useQueryClient()
  const insets = useSafeAreaInsets()
  const [stopping, setStopping] = useState<string | null>(null)
  const [funding, setFunding] = useState(false)

  const decimals = new Map((holdings.data?.tokens ?? []).map((t) => [t.mint.toBase58(), t.decimals]))
  const value = useProtectedUsd(guards.data, decimals)
  const list = guards.data ?? []
  const active = list.filter((g) => g.status === GuardStatus.Active)
  const armedCount = active.filter((g) => relay.armed[g.address.toBase58()]).length
  const gates = [...new Set(active.map((g) => g.safeWallet.toBase58()))]
  const guardedMints = new Set(active.map((g) => g.mint.toBase58()))

  async function onStop(g: GuardAccount) {
    setStopping(g.address.toBase58())
    try {
      const r = await stopRescue(g)
      snack(r.detail)
    } catch (e) {
      snack(humanError(e))
    } finally {
      setStopping(null)
    }
  }

  async function onFunds() {
    if (!owner) return
    setFunding(true)
    const r = await getTestFunds(owner)
    setFunding(false)
    snack(r.message)
    if (r.ok) setTimeout(() => void holdings.refetch(), 4000)
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: color.ground }}
      contentContainerStyle={{ paddingBottom: space(4) }}
      refreshControl={
        <RefreshControl
          refreshing={guards.isRefetching}
          onRefresh={() => void qc.invalidateQueries()}
          colors={[color.rescue]}
          progressBackgroundColor={color.surface}
        />
      }
    >
      {/* Header: what is protected, over the contour map */}
      <View style={[styles.header, { paddingTop: insets.top + space(1) }]}>
        <Contours opacity={0.4} />
        <View style={styles.brandRow}>
          <Mark size={32} />
          <T v="title" style={{ flex: 1 }} accessibilityRole="header">
            Failsafe
          </T>
          <BarPill label="Devnet" />
          <BarPill label={relay.on ? 'Relay on' : 'Relay off'} dot={relay.on ? color.safe : color.faint} />
        </View>

        <View style={{ marginTop: space(3), gap: space(0.5) }}>
          <T v="label" c={color.muted}>
            Protected now
          </T>
          {value.usd === null ? <T v="hero">—</T> : <CountUp value={value.usd} format={(n) => money(n)} />}
          <View style={styles.subRow}>
            <View
              style={[
                styles.dot,
                { backgroundColor: armedCount ? color.rescue : active.length ? color.safe : color.faint },
              ]}
            />
            <T v="small" c={armedCount ? color.rescue : color.muted}>
              {armedCount
                ? `${armedCount} guard${armedCount > 1 ? 's' : ''} armed. Rescue pending.`
                : active.length
                  ? `${active.length} guard${active.length > 1 ? 's' : ''} watching · exit to ${gates.length === 1 ? short(gates[0]) : `${gates.length} safe wallets`}`
                  : 'Nothing guarded yet'}
            </T>
          </View>
        </View>

        <View style={styles.actions}>
          <ActionButton
            primary
            icon="shield-plus-outline"
            label="New guard"
            onPress={() => router.push('/guard/new')}
          />
          <ActionButton icon="text-search" label="Ask" onPress={() => router.navigate('/ask')} />
          <ActionButton icon="radio-tower" label="Relay" onPress={() => router.navigate('/relay')} />
          <ActionButton
            icon={funding ? 'timer-sand' : 'water-plus-outline'}
            label="Test funds"
            onPress={() => void onFunds()}
          />
        </View>
      </View>

      <View style={styles.body}>
        <BackendNotices />
        {guards.error ? (
          <Notice
            level="danger"
            title="Guards could not load"
            body={humanError(guards.error)}
            action={{ label: 'Try again', onPress: () => void guards.refetch() }}
          />
        ) : null}

        <Section
          title="Guards"
          aside={
            list.length ? (
              <T v="small" c={color.muted}>{`${active.length} on · ${list.length - active.length} closed`}</T>
            ) : undefined
          }
        >
          {guards.isLoading ? (
            <View style={[styles.skeleton]} />
          ) : list.length === 0 && !guards.error ? (
            <Rise>
              <View style={styles.empty}>
                <RidgeScene height={150} />
                <View style={{ padding: space(2.5), gap: space(1), alignItems: 'center' }}>
                  <T v="title" style={{ textAlign: 'center' }}>
                    No guards on this ridge yet
                  </T>
                  <T v="small" c={color.muted} style={{ textAlign: 'center' }}>
                    Pick a token you hold and say what counts as danger. Failsafe watches CoinGecko and moves it to your
                    safe wallet, with time for you to stop it.
                  </T>
                  <Button
                    label="Set your first guard"
                    icon="plus"
                    onPress={() => router.push('/guard/new')}
                    style={{ marginTop: space(1), alignSelf: 'stretch' }}
                    big
                  />
                </View>
              </View>
            </Rise>
          ) : (
            <View style={{ gap: space(1.5) }}>
              {list.map((g, i) => (
                <Rise key={g.address.toBase58()} i={i}>
                  <GuardRow
                    g={g}
                    armed={relay.armed[g.address.toBase58()]}
                    onStop={onStop}
                    stopping={stopping === g.address.toBase58()}
                  />
                </Rise>
              ))}
            </View>
          )}
        </Section>

        {holdings.data ? (
          <Section title="In your wallet">
            <View style={styles.wallet}>
              <View style={[styles.holding, holdings.data.tokens.length ? styles.hair : null]}>
                <CoinLogo
                  uri="https://coin-images.coingecko.com/coins/images/4128/large/solana.png"
                  symbol="SOL"
                  size={36}
                />
                <View style={{ flex: 1 }}>
                  <T v="bodyStrong">SOL</T>
                  <T v="small" c={color.muted}>
                    {holdings.data.sol.toLocaleString(undefined, { maximumFractionDigits: 4 })} for fees
                  </T>
                </View>
              </View>
              {holdings.data.tokens.map((t, i) => (
                <HoldingRow
                  key={t.account.toBase58()}
                  t={t}
                  guarded={guardedMints.has(t.mint.toBase58())}
                  last={i === holdings.data!.tokens.length - 1}
                />
              ))}
            </View>
          </Section>
        ) : null}

        {list.length ? <Attribution at={value.at} /> : null}
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: space(2),
    paddingBottom: space(3),
    backgroundColor: '#0E1C28',
    borderBottomLeftRadius: radius.xl,
    borderBottomRightRadius: radius.xl,
    overflow: 'hidden',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: space(1), minHeight: 48 },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: space(1) },
  dot: { width: 8, height: 8, borderRadius: 4 },
  actions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: space(3),
    paddingHorizontal: space(0.5),
  },
  body: { padding: space(2), gap: space(3) },
  empty: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  skeleton: { height: 80, borderRadius: radius.lg, backgroundColor: color.surface },
  wallet: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    paddingHorizontal: space(2),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  holding: { flexDirection: 'row', alignItems: 'center', gap: space(1.5), minHeight: 64, paddingVertical: space(1) },
  hair: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
})
