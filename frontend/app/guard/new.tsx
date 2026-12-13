import { PublicKey } from '@solana/web3.js'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import * as Clipboard from 'expo-clipboard'
import { router } from 'expo-router'
import { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { fetchGuard, TriggerKind } from '@failsafe/core'
import { CoinLogo } from '@/components/ui/bits'
import { RidgeChart } from '@/components/ui/chart'
import { Attribution, Notice, Screen, TopBar, useSnack } from '@/components/ui/chrome'
import { Button, Card, Chip, ChipRow, Field, Icon, IconButton } from '@/components/ui/controls'
import { T } from '@/components/ui/text'
import { color, radius, risk, space } from '@/components/ui/theme'
import { BONK, GRACE_MS } from '@/lib/config'
import { fallFloor, short, TRIGGERS, triggerSentence, useMoney, windowLabel } from '@/lib/guards'
import { registerForSmsAlerts } from '@/lib/killswitch'
import { registerRemotePush } from '@/lib/notify'
import {
  useBackendStatus,
  useHoldings,
  usePriceSeries,
  useTokenLookup,
  useWatchedToken,
  type TokenHolding,
} from '@/lib/queries'
import { connection } from '@/lib/services'
import { humanError, useWalletActions } from '@/lib/tx'

const PRESETS: Record<TriggerKind, number[]> = {
  [TriggerKind.LiquidityPull]: [30, 50, 80],
  [TriggerKind.PriceDrop]: [20, 30, 50],
  [TriggerKind.HolderDump]: [10, 20, 40],
  // 0.1% and 0.5% fire within minutes on a liquid token: devnet end-to-end tests of a rescue.
  [TriggerKind.PriceMove]: [0.1, 0.5, 25, 40, 60],
}
/** Real-world defaults; the small test presets are never preselected. */
const DEFAULT_PCT: Record<TriggerKind, number> = {
  [TriggerKind.LiquidityPull]: 50,
  [TriggerKind.PriceDrop]: 30,
  [TriggerKind.HolderDump]: 20,
  [TriggerKind.PriceMove]: 25,
}
const defaultPct = (k: TriggerKind) => DEFAULT_PCT[k]
const WINDOWS = [15 * 60, 3600, 6 * 3600, 24 * 3600]
const SHARES = [100, 50, 25]

function asKey(s: string): PublicKey | null {
  try {
    return new PublicKey(s.trim())
  } catch {
    return null
  }
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: space(1.5) }}>
      <View style={styles.stepHead}>
        <View style={styles.stepNum}>
          <T v="dataStrong" c={color.onRescue} style={{ fontSize: 14, lineHeight: 18 }}>
            {n}
          </T>
        </View>
        <T v="title" accessibilityRole="header">
          {title}
        </T>
      </View>
      {children}
    </View>
  )
}

function HoldingOption({ t, selected, onPress }: { t: TokenHolding; selected: boolean; onPress: () => void }) {
  const cg = useWatchedToken(t.mint.toBase58())
  const guarded = !!t.delegate
  const sym = cg.data?.symbol?.toUpperCase() ?? short(t.mint)
  return (
    <Pressable
      onPress={onPress}
      disabled={guarded}
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled: guarded }}
      accessibilityLabel={`${sym}, ${t.ui} held${guarded ? ', already has a guard' : ''}`}
      android_ripple={{ color: '#FFFFFF14' }}
      style={[styles.option, selected && styles.optionOn, guarded && { opacity: 0.5 }]}
    >
      <CoinLogo uri={cg.data?.imageUrl} symbol={sym} size={40} />
      <View style={{ flex: 1 }}>
        <T v="bodyStrong">{sym}</T>
        <T v="small" c={color.muted}>
          {guarded ? 'Already has a guard' : cg.data ? cg.data.name : 'No CoinGecko market (devnet token)'}
        </T>
      </View>
      <T v="data">{t.ui.toLocaleString(undefined, { maximumFractionDigits: 4 })}</T>
      <Icon name={selected ? 'radiobox-marked' : 'radiobox-blank'} c={selected ? color.rescue : color.faint} />
    </Pressable>
  )
}

export default function NewGuard() {
  const { account } = useMobileWallet()
  const owner = account?.publicKey ?? null
  const holdings = useHoldings(owner)
  const backend = useBackendStatus()
  const { createGuard } = useWalletActions()
  const snack = useSnack()
  const insets = useSafeAreaInsets()

  const [pick, setPick] = useState<TokenHolding | null>(null)
  const heldCg = useWatchedToken(pick?.mint.toBase58())
  const [watchQuery, setWatchQuery] = useState('')
  const [kind, setKind] = useState(TriggerKind.LiquidityPull)
  const [pct, setPct] = useState(50)
  const [windowSecs, setWindowSecs] = useState(3600)
  const [share, setShare] = useState(100)
  const [safe, setSafe] = useState('')
  const [busy, setBusy] = useState(false)

  // the watched token: what the user typed, else the held token if CoinGecko knows it, else BONK as a stand-in
  const defaultWatch = pick && heldCg.data ? pick.mint.toBase58() : BONK
  const lookup = useTokenLookup(watchQuery.trim() || defaultWatch)
  const watch = lookup.data
  const series = usePriceSeries(watch?.token.topPool, '1D')
  const money = useMoney()
  const floor = fallFloor(kind, pct * 100, watch?.token.priceUsd)

  const safeKey = asKey(safe)
  const safeError =
    safe.trim() === ''
      ? null
      : !safeKey
        ? 'That is not a Solana address.'
        : owner && safeKey.equals(owner)
          ? 'Use a different wallet from the one being protected.'
          : null
  const amount = pick ? (pick.amount * BigInt(share)) / 100n : 0n
  const units = pick ? (pick.ui * share) / 100 : 0
  const programReady = backend.data?.program ?? false
  const ready = !!pick && !!watch && !!safeKey && !safeError && amount > 0n && programReady

  async function sign() {
    if (!ready || !pick || !watch || !safeKey) return
    setBusy(true)
    try {
      const r = await createGuard({
        tokenAccount: pick.account,
        mint: pick.mint,
        safeWallet: safeKey,
        watchMint: new PublicKey(watch.address),
        triggerKind: kind,
        thresholdBps: Math.round(pct * 100),
        windowSecs,
        amount,
      })
      const g = await fetchGuard(connection, r.guard).catch(() => null)
      if (g) void registerForSmsAlerts(g.address, g.nonce)
      void registerRemotePush(r.guard)
      snack('Guard is on. It shows on your board.')
      router.replace({ pathname: '/guard/[id]', params: { id: r.guard.toBase58() } })
    } catch (e) {
      snack(humanError(e))
    } finally {
      setBusy(false)
    }
  }

  const heldSym = pick ? (heldCg.data?.symbol?.toUpperCase() ?? short(pick.mint)) : 'your token'
  const watchSym = watch?.token.symbol.toUpperCase() ?? '…'

  return (
    <View style={{ flex: 1, backgroundColor: color.ground }}>
      <TopBar title="New guard" back />
      <Screen bottom={160}>
        {backend.data && !programReady ? (
          <Notice
            level="caution"
            icon="progress-wrench"
            title="Signing opens once the program is on devnet"
            body="You can fill this in now; the Sign button turns on when it is deployed."
          />
        ) : null}

        <Step n={1} title="Token to protect">
          {holdings.isLoading ? (
            <T v="data" c={color.muted}>
              Reading your wallet…
            </T>
          ) : !holdings.data?.tokens.length ? (
            <Notice
              level="info"
              icon="wallet-outline"
              title="No tokens in this wallet"
              body="Get test funds in Settings for 10 demo USDC, then come back."
              action={{ label: 'Open Settings', onPress: () => router.push('/settings') }}
            />
          ) : (
            <View style={{ gap: space(1) }} accessibilityRole="radiogroup">
              {holdings.data.tokens.map((t) => (
                <HoldingOption
                  key={t.account.toBase58()}
                  t={t}
                  selected={pick?.account.equals(t.account) ?? false}
                  onPress={() => setPick(t)}
                />
              ))}
            </View>
          )}
        </Step>

        <Step n={2} title="Watch on CoinGecko">
          <Field
            label="Token to watch"
            placeholder={watch ? `${watchSym} (default)` : 'Symbol, name or address'}
            value={watchQuery}
            onChangeText={setWatchQuery}
            help={
              pick && !heldCg.data
                ? 'This devnet token has no market, so a mainnet token stands in as the signal.'
                : 'The guard reads this token’s CoinGecko data.'
            }
          />
          {lookup.isFetching && !watch ? (
            <T v="data" c={color.muted}>
              Looking up…
            </T>
          ) : watch ? (
            <Card>
              <View style={styles.watchHead}>
                <CoinLogo uri={watch.token.imageUrl} symbol={watchSym} size={32} />
                <T v="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>
                  {watchSym}{' '}
                  <T v="small" c={color.muted}>
                    {watch.token.name}
                  </T>
                </T>
                <T v="small" c={color.muted}>
                  {short(watch.address)}
                </T>
              </View>
              {watch.warnings.length ? (
                watch.warnings.map((w) => {
                  const lvl = /honeypot|freeze/i.test(w) ? 'danger' : 'caution'
                  return (
                    <View key={w} style={styles.warn}>
                      <Icon
                        name={lvl === 'danger' ? 'alert-octagon-outline' : 'alert-outline'}
                        size={20}
                        c={risk[lvl].fg}
                      />
                      <T v="small" style={{ flex: 1 }}>
                        {w}
                      </T>
                    </View>
                  )
                })
              ) : (
                <View style={styles.warn}>
                  <Icon name="check-circle-outline" size={20} c={risk.ok.fg} />
                  <T v="small">No setup warnings from CoinGecko.</T>
                </View>
              )}
            </Card>
          ) : watchQuery.trim().length >= 2 ? (
            <T v="small" c={color.error}>
              CoinGecko has no Solana pool for “{watchQuery.trim()}”.
            </T>
          ) : null}
          {watch ? <Attribution /> : null}
        </Step>

        <Step n={3} title="What counts as danger">
          <ChipRow>
            {TRIGGERS.map((t) => (
              <Chip
                key={t.kind}
                label={t.name}
                selected={kind === t.kind}
                onPress={() => {
                  setKind(t.kind)
                  setPct(defaultPct(t.kind))
                }}
              />
            ))}
          </ChipRow>
          <T v="label" c={color.muted}>
            By how much
          </T>
          <ChipRow>
            {PRESETS[kind].map((p) => (
              <Chip key={p} mono label={`${p}%`} selected={pct === p} onPress={() => setPct(p)} />
            ))}
          </ChipRow>
          <T v="label" c={color.muted}>
            Within
          </T>
          <ChipRow>
            {WINDOWS.map((w) => (
              <Chip key={w} mono label={windowLabel(w)} selected={windowSecs === w} onPress={() => setWindowSecs(w)} />
            ))}
          </ChipRow>
          {watch && series.data?.points.length ? (
            <View style={styles.preview}>
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  paddingHorizontal: space(2),
                  paddingTop: space(1.5),
                }}
              >
                <T v="label" c={color.muted}>
                  {watchSym} · last 24 h
                </T>
                <T v="label" c={floor ? color.rescue : color.muted}>
                  {floor ? `Fall line ${money(floor)}` : 'Not a price trigger'}
                </T>
              </View>
              <RidgeChart
                points={series.data.points}
                height={130}
                floor={floor}
                floorLabel={floor ? `−${pct}%` : undefined}
                fmt={(v) => money(v)}
              />
            </View>
          ) : null}
        </Step>

        <Step n={4} title="How much moves">
          <ChipRow>
            {SHARES.map((s) => (
              <Chip
                key={s}
                mono
                label={s === 100 ? 'All' : `${s}%`}
                selected={share === s}
                onPress={() => setShare(s)}
              />
            ))}
          </ChipRow>
          {pick ? (
            <T v="data" c={color.muted}>
              {units.toLocaleString(undefined, { maximumFractionDigits: 4 })} {heldSym}
            </T>
          ) : null}
        </Step>

        <Step n={5} title="Safe wallet, the only exit">
          <Field
            label="Safe wallet address"
            placeholder="A wallet you control, ideally cold"
            value={safe}
            onChangeText={setSafe}
            error={safeError}
            help="Funds can only ever go here. Nobody, including the relays, can change it."
            right={
              <IconButton
                icon="content-paste"
                label="Paste address"
                onPress={() => void Clipboard.getStringAsync().then((s) => setSafe(s.trim()))}
              />
            }
          />
        </Step>
      </Screen>

      <View style={[styles.footer, { paddingBottom: insets.bottom + space(1.5) }]}>
        <T v="small" c={ready ? color.text : color.muted} accessibilityLiveRegion="polite">
          {pick && watch && safeKey && !safeError
            ? `If ${triggerSentence(kind, pct * 100, windowSecs).replace(/^(\w+)/, (m) => `${watchSym} ${m.toLowerCase()}`)}, ${units.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${heldSym} moves to ${short(safeKey)}. You get ${Math.round(GRACE_MS / 60_000)} min to stop it.`
            : 'Choose a token, a trigger and a safe wallet.'}
        </T>
        <Button
          big
          label="Sign with wallet"
          icon="draw-pen"
          disabled={!ready}
          busy={busy}
          onPress={() => void sign()}
        />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  stepHead: { flexDirection: 'row', alignItems: 'center', gap: space(1.5) },
  stepNum: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: color.rescue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(1.5),
    minHeight: 64,
    paddingHorizontal: space(2),
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.surface,
    overflow: 'hidden',
  },
  optionOn: { borderColor: color.rescue },
  watchHead: { flexDirection: 'row', gap: space(1.5), alignItems: 'center', minHeight: 48 },
  preview: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    marginTop: space(1),
  },
  warn: { flexDirection: 'row', alignItems: 'center', gap: space(1), minHeight: 32 },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    gap: space(1.5),
    paddingHorizontal: space(2),
    paddingTop: space(1.5),
    backgroundColor: color.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line,
  },
})
