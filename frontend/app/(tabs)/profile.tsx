import { useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import * as Clipboard from 'expo-clipboard'
import { router } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { GuardStatus } from '@failsafe/core'
import { Contours, RidgeScene } from '@/components/ui/art'
import { ALLOC_TONES, AllocationBar, CoinLogo, CountUp, Identicon, Rise } from '@/components/ui/bits'
import { Attribution, BarPill, Notice, useSnack } from '@/components/ui/chrome'
import { Button, Icon, IconButton, Section, StatusPill } from '@/components/ui/controls'
import { T } from '@/components/ui/text'
import { color, radius, space } from '@/components/ui/theme'
import { explorerAddress, explorerTx } from '@/lib/config'
import { short, startedAt, statusLabel, statusTone, statusWord, useMoney } from '@/lib/guards'
import { useActivity, useGuards, usePortfolio, type PortfolioLine } from '@/lib/queries'
import { useRelayState } from '@/lib/relay'
import { humanError } from '@/lib/tx'

const pct = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(2)}%`
const changeTone = (n: number | null) => (n === null ? color.faint : n >= 0 ? color.safe : color.text)

function HoldingLine({ l, share, i, last }: { l: PortfolioLine; share: number | null; i: number; last: boolean }) {
  const money = useMoney()
  return (
    <View style={[styles.line, !last && styles.hair]}>
      <View>
        <CoinLogo uri={l.logo} symbol={l.symbol} size={40} />
        {share !== null ? <View style={[styles.swatch, { backgroundColor: ALLOC_TONES[Math.min(i, 4)] }]} /> : null}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={styles.row}>
          <T v="bodyStrong" numberOfLines={1}>
            {l.symbol}
          </T>
          {l.guarded ? <StatusPill label="Guarded" c={color.safe} /> : null}
        </View>
        <T v="small" c={color.muted} numberOfLines={1}>
          {l.amount.toLocaleString(undefined, { maximumFractionDigits: 4 })}
          {share !== null ? ` · ${(share * 100).toFixed(1)}% of wallet` : ' · no market price'}
        </T>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <T v="dataStrong">{l.usd !== null ? money(l.usd, true) : '—'}</T>
        <T v="data" c={changeTone(l.change24h)} style={{ fontSize: 13 }}>
          {l.change24h !== null ? pct(l.change24h) : ''}
        </T>
      </View>
    </View>
  )
}

export default function Profile() {
  const { account, connect } = useMobileWallet()
  const owner = account?.publicKey ?? null
  const address = owner?.toBase58() ?? ''
  const guards = useGuards(owner)
  const relay = useRelayState()
  const activity = useActivity(owner)
  const money = useMoney()
  const snack = useSnack()
  const qc = useQueryClient()
  const insets = useSafeAreaInsets()

  const list = guards.data ?? []
  const active = list.filter((g) => g.status === GuardStatus.Active)
  const rescued = list.filter((g) => g.status === GuardStatus.Rescued).length
  const p = usePortfolio(owner, new Set(active.map((g) => g.mint.toBase58())))
  const priced = p.lines.filter((l) => l.usd !== null && l.usd > 0)
  const shareOf = (l: PortfolioLine) => (p.total && l.usd !== null ? l.usd / p.total : null)
  const guardedShare = p.total ? p.guardedUsd / p.total : 0
  const symbolFor = (mint: string) => p.lines.find((l) => l.mint === mint)?.symbol ?? short(mint)

  const copy = () => void Clipboard.setStringAsync(address).then(() => snack('Address copied.'))
  const open = (url: string) => void WebBrowser.openBrowserAsync(url).catch(() => snack('Could not open the browser.'))

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: color.ground }}
      contentContainerStyle={{ paddingBottom: space(4) }}
      refreshControl={
        <RefreshControl
          refreshing={p.holdings.isRefetching}
          onRefresh={() => void qc.invalidateQueries()}
          colors={[color.rescue]}
          progressBackgroundColor={color.surface}
        />
      }
    >
      <View style={[styles.header, { paddingTop: insets.top + space(1) }]}>
        <Contours opacity={0.4} />
        <View style={styles.row}>
          <T v="headline" style={{ flex: 1, fontSize: 26 }} accessibilityRole="header">
            Profile
          </T>
          <IconButton icon="cog-outline" label="Settings" onPress={() => router.push('/settings')} />
        </View>

        {owner ? (
          <>
            <View style={[styles.row, { marginTop: space(2), gap: space(1.5) }]}>
              <Identicon address={address} size={56} />
              <View style={{ flex: 1, gap: 4 }}>
                <T v="title" selectable>
                  {short(address, 6)}
                </T>
                <View style={[styles.row, { gap: space(0.75) }]}>
                  <BarPill label={account?.label ?? 'Wallet'} dot={color.safe} />
                  <BarPill label="Devnet" />
                </View>
              </View>
            </View>

            <View style={{ marginTop: space(3), gap: space(0.5) }}>
              <T v="label" c={color.muted}>
                Portfolio value
              </T>
              {p.total === null ? (
                <T v="hero" c={color.faint}>
                  —
                </T>
              ) : (
                <CountUp value={p.total} format={(n) => money(n)} />
              )}
              <View style={styles.row}>
                {p.change24h !== null ? (
                  <>
                    <Icon
                      name={p.change24h >= 0 ? 'arrow-top-right' : 'arrow-bottom-right'}
                      size={18}
                      c={p.change24h >= 0 ? color.safe : color.muted}
                    />
                    <T v="smallStrong" c={changeTone(p.change24h)}>
                      {pct(p.change24h)} today
                    </T>
                  </>
                ) : (
                  <T v="small" c={color.muted}>
                    {p.market.isLoading ? 'Pricing your wallet…' : 'No 24h change yet'}
                  </T>
                )}
              </View>
              {p.total !== null ? (
                <T v="small" c={color.faint}>
                  Devnet test funds, priced at real CoinGecko prices. Not real money.
                </T>
              ) : null}
            </View>

            {priced.length ? (
              <View style={{ marginTop: space(2.5), gap: space(1) }}>
                <AllocationBar parts={priced.map((l) => ({ key: l.key, share: shareOf(l) ?? 0 }))} />
                <T v="small" c={color.muted}>
                  {`${active.length} guard${active.length === 1 ? '' : 's'} on · ${rescued} rescued · ${Math.round(guardedShare * 100)}% of value guarded`}
                </T>
              </View>
            ) : null}

            <View style={[styles.row, { marginTop: space(2.5), gap: space(1) }]}>
              <Button kind="tonal" label="Copy address" icon="content-copy" onPress={copy} style={{ flex: 1 }} />
              <Button
                kind="outlined"
                label="Explorer"
                icon="open-in-new"
                onPress={() => open(explorerAddress(address))}
                style={{ flex: 1 }}
              />
            </View>
          </>
        ) : (
          <View style={{ marginTop: space(2), gap: space(2) }}>
            <View style={{ borderRadius: radius.lg, overflow: 'hidden' }}>
              <RidgeScene height={120} />
            </View>
            <T v="body" c={color.muted}>
              Connect a wallet to see what it holds, what is guarded and everything it did on devnet.
            </T>
            <Button
              label="Connect wallet"
              icon="wallet-outline"
              big
              onPress={() => void connect().catch((e: unknown) => snack(humanError(e)))}
            />
          </View>
        )}
      </View>

      {owner ? (
        <View style={styles.body}>
          {p.holdings.error ? (
            <Notice
              level="danger"
              title="Wallet could not load"
              body={humanError(p.holdings.error)}
              action={{ label: 'Try again', onPress: () => void p.holdings.refetch() }}
            />
          ) : null}

          <Section
            title="Holdings"
            aside={
              p.lines.length ? (
                <T v="small" c={color.muted}>{`${p.lines.length} asset${p.lines.length === 1 ? '' : 's'}`}</T>
              ) : undefined
            }
          >
            {p.holdings.isLoading ? (
              <View style={styles.skeleton} />
            ) : (
              <View style={styles.card}>
                {p.lines.map((l, i) => (
                  <HoldingLine
                    key={l.key}
                    l={l}
                    i={priced.indexOf(l)}
                    share={l.usd !== null && l.usd > 0 ? shareOf(l) : null}
                    last={i === p.lines.length - 1}
                  />
                ))}
              </View>
            )}
            {p.unpriced ? (
              <T v="small" c={color.faint}>
                {`${p.unpriced} devnet test token${p.unpriced === 1 ? ' has' : 's have'} no market price and ${p.unpriced === 1 ? 'is' : 'are'} not counted in the total.`}
              </T>
            ) : null}
          </Section>

          {list.length ? (
            <Section title="Your guards">
              <View style={styles.card}>
                {list.map((g, i) => {
                  const word = statusWord(g, !!relay.armed[g.address.toBase58()])
                  return (
                    <View key={g.address.toBase58()} style={[!(i === list.length - 1) && styles.hair]}>
                      <View style={styles.line}>
                        <View style={[styles.disc, { backgroundColor: statusTone(word) + '22' }]}>
                          <Icon name="shield-half-full" size={20} c={statusTone(word)} />
                        </View>
                        <View style={{ flex: 1, gap: 2 }}>
                          <T v="bodyStrong">{`${symbolFor(g.mint.toBase58())} guard`}</T>
                          <T v="small" c={color.muted}>{`Set ${startedAt(g.createdAt)} · to ${short(g.safeWallet)}`}</T>
                        </View>
                        <StatusPill label={statusLabel[word]} c={statusTone(word)} />
                        <IconButton
                          icon="chevron-right"
                          label={`Open ${symbolFor(g.mint.toBase58())} guard`}
                          c={color.faint}
                          onPress={() => router.push(`/guard/${g.address.toBase58()}`)}
                        />
                      </View>
                    </View>
                  )
                })}
              </View>
            </Section>
          ) : null}

          <Section
            title="Activity"
            aside={<Button kind="text" label="All" icon="open-in-new" onPress={() => open(explorerAddress(address))} />}
          >
            {activity.isLoading ? (
              <View style={styles.skeleton} />
            ) : activity.data?.length ? (
              <View style={styles.card}>
                {activity.data.map((s, i) => (
                  <Rise key={s.signature} i={i}>
                    <View style={[styles.line, i < activity.data!.length - 1 && styles.hair]}>
                      <View style={[styles.disc, { backgroundColor: (s.err ? color.error : color.ice) + '22' }]}>
                        <Icon
                          name={s.err ? 'alert-circle-outline' : 'swap-horizontal'}
                          size={20}
                          c={s.err ? color.error : color.ice}
                        />
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <T v="bodyStrong">
                          {s.err ? 'Failed transaction' : s.memo ? s.memo.replace(/^\[\d+\]\s*/, '') : 'Transaction'}
                        </T>
                        <T v="small" c={color.muted}>
                          {`${s.blockTime ? startedAt(s.blockTime) : 'Pending'} · ${short(s.signature, 5)}`}
                        </T>
                      </View>
                      <IconButton
                        icon="open-in-new"
                        label="Open in explorer"
                        c={color.faint}
                        onPress={() => open(explorerTx(s.signature))}
                      />
                    </View>
                  </Rise>
                ))}
              </View>
            ) : (
              <T v="small" c={color.muted}>
                No transactions yet. Get test funds from the Board to start.
              </T>
            )}
          </Section>

          {p.market.data ? <Attribution at={p.market.data.at} /> : null}
        </View>
      ) : null}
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
  row: { flexDirection: 'row', alignItems: 'center', gap: space(1) },
  body: { padding: space(2), gap: space(3) },
  card: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    paddingHorizontal: space(2),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: space(1.5), minHeight: 64, paddingVertical: space(1) },
  hair: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  swatch: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: color.surface,
  },
  disc: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  skeleton: { height: 80, borderRadius: radius.lg, backgroundColor: color.surface },
})
