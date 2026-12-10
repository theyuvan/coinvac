import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { router } from 'expo-router'
import { useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { GuardStatus, type GuardAccount } from '@failsafe/core'
import { BackendNotices } from '@/components/backend-notices'
import { BoardHeader, GuardRow } from '@/components/guard-row'
import { Attribution, BarPill, Notice, TopBar, useSnack } from '@/components/ui/chrome'
import { Button, Icon } from '@/components/ui/controls'
import { T } from '@/components/ui/text'
import { color, space } from '@/components/ui/theme'
import { short, useMoney } from '@/lib/guards'
import { stopRescue } from '@/lib/killswitch'
import { useGuards, useHoldings } from '@/lib/queries'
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

export default function Board() {
  const { account } = useMobileWallet()
  const owner = account?.publicKey ?? null
  const guards = useGuards(owner)
  const holdings = useHoldings(owner)
  const relay = useRelayState()
  const money = useMoney()
  const snack = useSnack()
  const qc = useQueryClient()
  const [stopping, setStopping] = useState<string | null>(null)

  const decimals = new Map((holdings.data?.tokens ?? []).map((t) => [t.mint.toBase58(), t.decimals]))
  const value = useProtectedUsd(guards.data, decimals)
  const list = guards.data ?? []
  const active = list.filter((g) => g.status === GuardStatus.Active)
  const gates = [...new Set(active.map((g) => g.safeWallet.toBase58()))]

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

  return (
    <View style={{ flex: 1 }}>
      <TopBar
        title="Failsafe"
        right={
          <View style={{ flexDirection: 'row', gap: space(1) }}>
            <BarPill label="DEVNET" />
            <BarPill label={relay.on ? 'RELAY ON' : 'RELAY OFF'} dot={relay.on ? '#13803F' : '#0B1A2B66'} />
          </View>
        }
      />
      <View style={styles.summary}>
        <T v="small" c={color.onShell} numberOfLines={2}>
          <T v="label" c={color.onShell} style={{ fontFamily: 'OverpassMono_700Bold' }}>
            {active.length}
          </T>
          {active.length === 1 ? ' guard on' : ' guards on'}
          {active.length ? (
            <>
              {' · '}
              <T v="label" c={color.onShell} style={{ fontFamily: 'OverpassMono_700Bold' }}>
                {money(value.usd, true)}
              </T>
              {' protected · only exit '}
              <T v="label" c={color.onShell} style={{ fontFamily: 'OverpassMono_700Bold' }}>
                {gates.length === 1 ? short(gates[0]) : `${gates.length} safe wallets`}
              </T>
            </>
          ) : null}
        </T>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 120 }}
        refreshControl={
          <RefreshControl
            refreshing={guards.isRefetching}
            onRefresh={() => void qc.invalidateQueries()}
            colors={[color.onShell]}
            progressBackgroundColor={color.shell}
          />
        }
      >
        <View style={{ padding: space(2), gap: space(2) }}>
          <BackendNotices />
          {guards.error ? (
            <Notice level="danger" title="The board could not load" body={humanError(guards.error)} action={{ label: 'Try again', onPress: () => void guards.refetch() }} />
          ) : null}
        </View>

        <BoardHeader />
        {guards.isLoading ? (
          <View style={styles.empty}>
            <T v="data" c={color.muted}>
              Loading the board…
            </T>
          </View>
        ) : list.length === 0 && !guards.error ? (
          <View style={styles.empty}>
            <Icon name="shield-outline" size={32} c={color.faint} />
            <T v="title">No guards yet</T>
            <T v="small" c={color.muted} style={{ textAlign: 'center' }}>
              Pick a token you hold and say what counts as danger. Failsafe watches CoinGecko and moves it to your safe wallet, with time for you to stop it.
            </T>
            <Button label="Set your first guard" icon="plus" onPress={() => router.push('/guard/new')} style={{ marginTop: space(1) }} />
          </View>
        ) : (
          list.map((g) => (
            <GuardRow key={g.address.toBase58()} g={g} armed={relay.armed[g.address.toBase58()]} onStop={onStop} stopping={stopping === g.address.toBase58()} />
          ))
        )}
        {list.length ? (
          <View style={{ paddingHorizontal: space(2), paddingTop: space(2) }}>
            <Attribution at={value.at} />
          </View>
        ) : null}
      </ScrollView>

      {list.length ? (
        <Pressable
          onPress={() => router.push('/guard/new')}
          accessibilityRole="button"
          accessibilityLabel="New guard"
          android_ripple={{ color: '#00000022' }}
          style={styles.fab}
        >
          <Icon name="plus" c={color.onShell} />
          <T v="label" c={color.onShell} style={{ fontFamily: 'Overpass_700Bold' }}>
            New guard
          </T>
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  summary: { backgroundColor: color.shell, paddingHorizontal: space(2), paddingBottom: space(1.5), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#0B1A2B26' },
  empty: { alignItems: 'center', gap: space(1), paddingHorizontal: space(4), paddingVertical: space(5) },
  fab: {
    position: 'absolute',
    right: space(2),
    bottom: space(2),
    height: 56,
    paddingHorizontal: space(2.5),
    borderRadius: 16,
    backgroundColor: color.shell,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(1.5),
    elevation: 4,
    overflow: 'hidden',
  },
})
