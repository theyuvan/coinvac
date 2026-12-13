import { useLocalSearchParams } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { useEffect, useState } from 'react'
import { Alert, StyleSheet, View } from 'react-native'
import { GuardStatus, type GuardAccount } from '@failsafe/core'
import { Attribution, Notice, Screen, TopBar, useSnack } from '@/components/ui/chrome'
import { CoinLogo, Pulse, Rise } from '@/components/ui/bits'
import { RidgeChart } from '@/components/ui/chart'
import { Button, Card, DataRow, Icon, Section, Segmented, StatusPill } from '@/components/ui/controls'
import { T } from '@/components/ui/text'
import { color, radius, space } from '@/components/ui/theme'
import { explorerAddress, explorerTx, GRACE_MS } from '@/lib/config'
import {
  clock,
  fallFloor,
  proofLine,
  short,
  startedAt,
  statusLabel,
  statusTone,
  statusWord,
  triggerMeta,
  triggerSentence,
  useMoney,
  useNow,
  windowLabel,
} from '@/lib/guards'
import { killSwitch, smsAvailable, stopRescue } from '@/lib/killswitch'
import { useGuard, useMintDecimals, usePriceSeries, useWatchedToken, type ChartRange } from '@/lib/queries'
import { useRelayState } from '@/lib/relay'
import { useSeenStatus } from '@/lib/seen'
import { humanError, useWalletActions } from '@/lib/tx'

const REASONS: Record<number, string> = {
  1: 'Liquidity was pulled from the pool',
  2: 'Top holders sold',
  3: 'Price fell past your line',
  4: 'Price moved past your line',
}

export default function GuardDetail() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const guard = useGuard(id)
  const g = guard.data
  return (
    <View style={{ flex: 1, backgroundColor: color.ground }}>
      <TopBar title="Guard" back />
      {guard.isLoading ? (
        <Screen>
          <T v="data" c={color.muted}>
            Loading guard…
          </T>
        </Screen>
      ) : !g ? (
        <Screen>
          <Notice
            level="info"
            icon="archive-outline"
            title="This guard is closed"
            body="Its account was closed and the rent went back to your wallet. Nothing is watched any more."
          />
        </Screen>
      ) : (
        <Detail g={g} />
      )}
    </View>
  )
}

function Detail({ g }: { g: GuardAccount }) {
  const relay = useRelayState()
  const armed = relay.armed[g.address.toBase58()]
  const word = statusWord(g, !!armed)
  const seen = useSeenStatus(g.address.toBase58(), word)
  const markSeen = seen.markSeen
  useEffect(() => {
    markSeen()
  }, [markSeen])
  const held = useWatchedToken(g.mint.toBase58())
  const watched = useWatchedToken(g.watchMint.toBase58())
  const decimals = useMintDecimals(g.mint)
  const money = useMoney()
  const snack = useSnack()
  const { cancelGuard, closeGuard } = useWalletActions()
  const [busy, setBusy] = useState<string | null>(null)
  const now = useNow(!!armed)
  const [range, setRange] = useState<ChartRange>('1D')
  const series = usePriceSeries(watched.data?.topPool, range)

  const units = Number(g.amount) / 10 ** (decimals.data ?? 6)
  const sym = held.data?.symbol?.toUpperCase() ?? short(g.mint)
  const watchSym = watched.data?.symbol?.toUpperCase() ?? short(g.watchMint)
  const value = held.data?.priceUsd != null ? units * held.data.priceUsd : null
  const tone = statusTone(word)
  const retired = g.status !== GuardStatus.Active
  const floor = retired ? null : fallFloor(g.triggerKind, g.thresholdBps, watched.data?.priceUsd)

  async function run(key: string, fn: () => Promise<string | void>, done: string) {
    setBusy(key)
    try {
      const sig = await fn()
      snack(
        sig
          ? { text: done, action: { label: 'View', onPress: () => void WebBrowser.openBrowserAsync(explorerTx(sig)) } }
          : done,
      )
    } catch (e) {
      snack(humanError(e))
    } finally {
      setBusy(null)
    }
  }

  const confirmOff = () =>
    Alert.alert(
      'Turn off this guard?',
      `${sym} stops being watched and Failsafe can no longer move it. You can set a new guard any time.`,
      [
        { text: 'Keep it on', style: 'cancel' },
        {
          text: 'Turn off',
          style: 'destructive',
          onPress: () => void run('off', () => cancelGuard(g.address), 'Guard is off.'),
        },
      ],
    )

  const confirmKill = () =>
    Alert.alert(
      'Kill switch',
      `Turns the guard off with this phone's key, no wallet needed. Goes by internet first${smsAvailable() ? ', then by SMS to the relays if you are offline' : ''}.`,
      [
        { text: 'Cancel', style: 'cancel' },
        ...(smsAvailable()
          ? [
              {
                // Offline path on purpose: signed SMS to the relays, who submit it onchain.
                text: 'By SMS only',
                onPress: () =>
                  void run(
                    'kill',
                    async () => {
                      const r = await killSwitch(g, 'sms')
                      if (!r.ok) throw new Error(r.detail)
                      return undefined
                    },
                    'Kill switch sent by SMS. A relay replies by SMS when the guard is off.',
                  ),
              },
            ]
          : []),
        {
          text: 'Turn off now',
          style: 'destructive',
          onPress: () =>
            void run(
              'kill',
              async () => {
                const r = await killSwitch(g)
                if (!r.ok) throw new Error(r.detail)
                return r.signature
              },
              'Kill switch sent. The guard is turning off.',
            ),
        },
      ],
    )

  return (
    <Screen>
      <Rise>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(1.5) }}>
          <CoinLogo uri={held.data?.imageUrl} symbol={sym} size={52} ring={armed ? color.rescue : undefined} />
          <View style={{ flex: 1, gap: 4 }}>
            <T v="headline">{sym}</T>
            <StatusPill label={statusLabel[word]} c={tone} />
          </View>
        </View>
      </Rise>
      <Rise i={1}>
        <T v="hero" c={retired ? color.retired : color.text} accessibilityLabel={`Guarded value ${money(value)}`}>
          {money(value)}
        </T>
        <T v="small" c={color.muted}>
          {units.toLocaleString(undefined, { maximumFractionDigits: 4 })} {sym} guarded
        </T>
      </Rise>

      <Rise i={2}>
        <View style={styles.chartCard}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: space(2),
              paddingTop: space(1.5),
            }}
          >
            <T v="label" c={color.muted}>
              {watchSym} price
            </T>
            {floor ? (
              <T v="label" c={color.rescue}>
                Fall line {money(floor)}
              </T>
            ) : null}
          </View>
          <View style={{ marginTop: space(1) }}>
            {watched.data?.topPool ? (
              <RidgeChart
                points={series.data?.points ?? []}
                height={170}
                floor={floor}
                floorLabel={floor ? `−${(g.thresholdBps / 100).toFixed(0)}%` : undefined}
                fmt={(v) => money(v)}
                tone={retired ? color.retired : color.ice}
              />
            ) : (
              <View style={{ height: 100, alignItems: 'center', justifyContent: 'center' }}>
                <T v="small" c={color.muted}>
                  No price history for this token.
                </T>
              </View>
            )}
          </View>
          <View style={{ padding: space(1.5) }}>
            <Segmented options={['1H', '1D', '7D', '30D'] as const} value={range} onChange={setRange} />
          </View>
        </View>
      </Rise>

      {armed ? (
        <Pulse active radius={radius.lg}>
          <Card style={styles.armed}>
            <View style={{ gap: space(1), paddingVertical: space(1) }}>
              <T v="bodyStrong" c={color.rescue}>
                Danger: {armed.reason}
              </T>
              <T v="hero" c={color.rescue}>
                {clock(armed.rescueAt - now)}
              </T>
              <T v="small" c={color.text}>
                Then {sym} moves to {short(g.safeWallet)}. Stop it if this is a false alarm; the guard stays on.
              </T>
              <Button
                kind="armed"
                big
                label="STOP rescue"
                icon="hand-back-left-outline"
                busy={busy === 'stop'}
                onPress={() =>
                  void run(
                    'stop',
                    async () => {
                      const r = await stopRescue(g)
                      if (!r.ok) throw new Error(r.detail)
                    },
                    'Rescue stopped. The guard stays on.',
                  )
                }
              />
            </View>
          </Card>
        </Pulse>
      ) : g.status === GuardStatus.Active ? (
        // Another relay may have armed it (alert by push or SMS) while this phone's relay did not.
        <Card>
          <View style={{ gap: space(1) }}>
            <T v="small" c={color.muted}>
              Got a danger alert for this guard? Stop the pending rescue on every relay. The guard stays on.
            </T>
            <Button
              kind="tonal"
              label="STOP pending rescue"
              icon="hand-back-left-outline"
              busy={busy === 'stop'}
              onPress={() =>
                void run(
                  'stop',
                  async () => {
                    const r = await stopRescue(g)
                    if (!r.ok) throw new Error(r.detail)
                  },
                  'Rescue stopped on every relay. The guard stays on.',
                )
              }
            />
          </View>
        </Card>
      ) : null}

      {g.status === GuardStatus.Rescued ? (
        <Notice
          level="ok"
          icon="shield-check-outline"
          title={`Moved to ${short(g.safeWallet)}`}
          body={`${REASONS[g.reasonCode] ?? 'The trigger fired'}. Your tokens are in your safe wallet. Close the guard to get the rent back.`}
        />
      ) : g.status === GuardStatus.Cancelled ? (
        <Notice
          level="info"
          icon="power"
          title="This guard is off"
          body="Nothing is watched. Close it to get the rent back."
        />
      ) : null}

      <Section title="Trigger">
        <Card>
          <DataRow k="Watching" v={`${watchSym} · ${triggerMeta(g.triggerKind).name}`} />
          <DataRow k="Fires when" v={triggerSentence(g.triggerKind, g.thresholdBps, g.windowSecs)} />
          <DataRow
            k="Live figure"
            v={proofLine(g.triggerKind, watched.data)}
            c={retired ? color.retired : color.text}
          />
          <DataRow k="Window" v={windowLabel(g.windowSecs)} />
          <DataRow k="Set" v={startedAt(g.createdAt)} last />
        </Card>
        <Attribution at={watched.data?.fetchedAt} />
      </Section>

      <Section title="Route">
        <View style={styles.route}>
          <RouteEnd icon="wallet-outline" label="This wallet" sub={short(g.tokenAccount)} c={color.muted} />
          <View style={styles.rope}>
            <View style={styles.ropeLine} />
            <View style={styles.lock}>
              <Icon name="lock-outline" size={16} c={color.safe} />
            </View>
          </View>
          <RouteEnd icon="shield-check-outline" label="Safe wallet" sub={short(g.safeWallet)} c={color.safe} />
        </View>
        <Card>
          <DataRow k="From" v={short(g.tokenAccount, 6)} />
          <DataRow k="Only exit" v={short(g.safeWallet, 6)} c={color.safe} />
          <DataRow k="Time to stop" v={`${Math.round(GRACE_MS / 60_000)} min`} />
          <DataRow k="Phone key" v={short(g.phoneKey, 6)} last />
        </Card>
        <T v="small" c={color.muted}>
          The program only lets the guarded amount go to the safe wallet. Relays can trigger the move; they can never
          choose where it goes.
        </T>
      </Section>

      <View style={{ gap: space(1.5) }}>
        {g.status === GuardStatus.Active ? (
          <>
            <Button
              kind="outlined"
              label="Turn off with wallet"
              icon="power"
              busy={busy === 'off'}
              onPress={confirmOff}
            />
            <Button
              kind="tonal"
              label="Kill switch, no wallet"
              icon="cellphone-key"
              busy={busy === 'kill'}
              onPress={confirmKill}
            />
          </>
        ) : (
          <Button
            label="Close guard and get rent back"
            icon="archive-arrow-down-outline"
            busy={busy === 'close'}
            onPress={() => void run('close', () => closeGuard(g), 'Guard closed. Rent is back in your wallet.')}
          />
        )}
        <Button
          kind="text"
          label="View on Solana Explorer"
          icon="open-in-new"
          onPress={() => void WebBrowser.openBrowserAsync(explorerAddress(g.address.toBase58()))}
        />
      </View>
    </Screen>
  )
}

function RouteEnd({
  icon,
  label,
  sub,
  c,
}: {
  icon: 'wallet-outline' | 'shield-check-outline'
  label: string
  sub: string
  c: string
}) {
  return (
    <View style={{ alignItems: 'center', gap: 4, width: 104 }}>
      <View style={[styles.end, { borderColor: c + '66', backgroundColor: c + '18' }]}>
        <Icon name={icon} size={24} c={c} />
      </View>
      <T v="smallStrong">{label}</T>
      <T v="small" c={color.muted} style={{ fontSize: 12 }}>
        {sub}
      </T>
    </View>
  )
}

const styles = StyleSheet.create({
  armed: { borderWidth: 1, borderColor: color.rescue, backgroundColor: '#2A1A14' },
  chartCard: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  route: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    padding: space(2),
    borderRadius: radius.lg,
    backgroundColor: color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  end: { width: 52, height: 52, borderRadius: 26, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  rope: { flex: 1, height: 52, justifyContent: 'center', alignItems: 'center' },
  ropeLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderTopWidth: 2,
    borderStyle: 'dashed',
    borderColor: color.muted + '88',
  },
  lock: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: color.ground,
    borderWidth: 1,
    borderColor: color.safe + '66',
    alignItems: 'center',
    justifyContent: 'center',
  },
})
