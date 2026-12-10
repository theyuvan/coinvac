import { useLocalSearchParams } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { useState } from 'react'
import { Alert, StyleSheet, View } from 'react-native'
import { GuardStatus, type GuardAccount } from '@failsafe/core'
import { Attribution, Notice, Screen, TopBar, useSnack } from '@/components/ui/chrome'
import { Button, Card, DataRow, Section } from '@/components/ui/controls'
import { Flap } from '@/components/ui/flap'
import { T } from '@/components/ui/text'
import { color, space } from '@/components/ui/theme'
import { explorerAddress, explorerTx, GRACE_MS } from '@/lib/config'
import { clock, proofLine, short, startedAt, statusWord, triggerMeta, triggerSentence, useMoney, useNow, windowLabel } from '@/lib/guards'
import { killSwitch, smsAvailable, stopRescue } from '@/lib/killswitch'
import { useGuard, useMintDecimals, useWatchedToken } from '@/lib/queries'
import { useRelayState } from '@/lib/relay'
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
    <View style={{ flex: 1 }}>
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
  const held = useWatchedToken(g.mint.toBase58())
  const watched = useWatchedToken(g.watchMint.toBase58())
  const decimals = useMintDecimals(g.mint)
  const money = useMoney()
  const snack = useSnack()
  const { cancelGuard, closeGuard } = useWalletActions()
  const [busy, setBusy] = useState<string | null>(null)
  const now = useNow(!!armed)

  const units = Number(g.amount) / 10 ** (decimals.data ?? 6)
  const sym = held.data?.symbol?.toUpperCase() ?? short(g.mint)
  const watchSym = watched.data?.symbol?.toUpperCase() ?? short(g.watchMint)
  const value = held.data?.priceUsd != null ? units * held.data.priceUsd : null
  const fg = word === 'ARMED' ? color.armed : word === 'MOVED' ? color.moved : word === 'OFF' ? color.retired : color.text
  const retired = g.status !== GuardStatus.Active

  async function run(key: string, fn: () => Promise<string | void>, done: string) {
    setBusy(key)
    try {
      const sig = await fn()
      snack(sig ? { text: done, action: { label: 'View', onPress: () => void WebBrowser.openBrowserAsync(explorerTx(sig)) } } : done)
    } catch (e) {
      snack(humanError(e))
    } finally {
      setBusy(null)
    }
  }

  const confirmOff = () =>
    Alert.alert('Turn off this guard?', `${sym} stops being watched and Failsafe can no longer move it. You can set a new guard any time.`, [
      { text: 'Keep it on', style: 'cancel' },
      { text: 'Turn off', style: 'destructive', onPress: () => void run('off', () => cancelGuard(g.address), 'Guard is off.') },
    ])

  const confirmKill = () =>
    Alert.alert(
      'Kill switch',
      `Turns the guard off with this phone's key, no wallet needed. Goes by internet first${smsAvailable() ? ', then by SMS to the relays if you are offline' : ''}.`,
      [
        { text: 'Cancel', style: 'cancel' },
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
      {/* the departure: status + one large figure */}
      <View style={{ gap: space(2) }}>
        <Flap word={word} fg={fg} bg={color.row} size="large" />
        <View>
          <T v="display" c={retired ? color.retired : color.text} accessibilityLabel={`Guarded value ${money(value)}`}>
            {money(value)}
          </T>
          <T v="data" c={color.muted}>
            {units.toLocaleString(undefined, { maximumFractionDigits: 4 })} {sym}
          </T>
        </View>
      </View>

      {armed ? (
        <Card style={styles.armed}>
          <View style={{ gap: space(1), paddingVertical: space(1) }}>
            <T v="bodyStrong" c={color.armed}>
              Danger: {armed.reason}
            </T>
            <T v="display" c={color.armed} style={{ fontSize: 36, lineHeight: 44 }}>
              {clock(armed.rescueAt - now)}
            </T>
            <T v="small" c={color.text}>
              Then {sym} moves to {short(g.safeWallet)}. Stop it if this is a false alarm; the guard stays on.
            </T>
            <Button
              kind="armed"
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
      ) : null}

      {g.status === GuardStatus.Rescued ? (
        <Notice
          level="ok"
          icon="shield-check-outline"
          title={`Moved to ${short(g.safeWallet)}`}
          body={`${REASONS[g.reasonCode] ?? 'The trigger fired'}. Your tokens are in your safe wallet. Close the guard to get the rent back.`}
        />
      ) : g.status === GuardStatus.Cancelled ? (
        <Notice level="info" icon="power" title="This guard is off" body="Nothing is watched. Close it to get the rent back." />
      ) : null}

      <Section title="Trigger">
        <Card>
          <DataRow k="Watching" v={`${watchSym} · ${triggerMeta(g.triggerKind).name}`} />
          <DataRow k="Fires when" v={triggerSentence(g.triggerKind, g.thresholdBps, g.windowSecs)} />
          <DataRow k="Live figure" v={proofLine(g.triggerKind, watched.data)} c={retired ? color.retired : color.text} />
          <DataRow k="Window" v={windowLabel(g.windowSecs)} />
          <DataRow k="Set" v={startedAt(g.createdAt)} last />
        </Card>
        <Attribution at={watched.data?.fetchedAt} />
      </Section>

      <Section title="Route">
        <Card>
          <DataRow k="From" v={short(g.tokenAccount, 6)} />
          <DataRow k="Only exit" v={short(g.safeWallet, 6)} c={color.shell} />
          <DataRow k="Time to stop" v={`${Math.round(GRACE_MS / 60_000)} min`} />
          <DataRow k="Phone key" v={short(g.phoneKey, 6)} last />
        </Card>
        <T v="small" c={color.muted}>
          The program only lets the guarded amount go to the safe wallet. Relays can trigger the move; they can never choose where it goes.
        </T>
      </Section>

      <View style={{ gap: space(1.5) }}>
        {g.status === GuardStatus.Active ? (
          <>
            <Button kind="outlined" label="Turn off with wallet" icon="power" busy={busy === 'off'} onPress={confirmOff} />
            <Button kind="tonal" label="Kill switch, no wallet" icon="cellphone-key" busy={busy === 'kill'} onPress={confirmKill} />
          </>
        ) : (
          <Button label="Close guard and get rent back" icon="archive-arrow-down-outline" busy={busy === 'close'} onPress={() => void run('close', () => closeGuard(g), 'Guard closed. Rent is back in your wallet.')} />
        )}
        <Button kind="text" label="View on Solana Explorer" icon="open-in-new" onPress={() => void WebBrowser.openBrowserAsync(explorerAddress(g.address.toBase58()))} />
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  armed: { borderWidth: 1, borderColor: color.armed, backgroundColor: '#FF8A1F14' },
})
