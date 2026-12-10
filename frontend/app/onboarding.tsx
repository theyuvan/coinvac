import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { router } from 'expo-router'
import { useEffect, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { BackendNotices } from '@/components/backend-notices'
import { useSnack } from '@/components/ui/chrome'
import { Button } from '@/components/ui/controls'
import { Flap } from '@/components/ui/flap'
import { T } from '@/components/ui/text'
import { color, font, space } from '@/components/ui/theme'
import { GRACE_MS } from '@/lib/config'
import { getTestFunds } from '@/lib/funds'
import { setupNotifications } from '@/lib/notify'
import { short } from '@/lib/guards'
import { useSettings } from '@/lib/settings'
import { humanError } from '@/lib/tx'

const DEMO: { word: string; time: string; fg: string; line: string }[] = [
  { word: 'WATCH', time: '09:41', fg: color.text, line: 'Liq $4.2M' },
  { word: 'ARMED', time: '04:59', fg: color.armed, line: 'Liq −62% in 40 min' },
  { word: 'MOVED', time: '09:46', fg: color.moved, line: 'In your safe wallet' },
]

/** One departure that plays the whole story: watching, danger with time to stop, moved. */
function DemoRow() {
  const [i, setI] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setI((n) => (n + 1) % DEMO.length), 2600)
    return () => clearInterval(t)
  }, [])
  const d = DEMO[i]
  return (
    <View style={styles.demo} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={styles.demoHead}>
        <T v="column" c={color.faint} style={{ width: 64 }}>
          TIME
        </T>
        <T v="column" c={color.faint} style={{ flex: 1 }}>
          TOKEN · TRIGGER
        </T>
        <T v="column" c={color.faint}>
          STATUS
        </T>
      </View>
      <View style={styles.demoRow}>
        <T v={d.word === 'ARMED' ? 'dataStrong' : 'data'} c={d.word === 'ARMED' ? color.armed : color.muted} style={{ width: 64 }}>
          {d.time}
        </T>
        <View style={{ flex: 1, gap: 2 }}>
          <T v="bodyStrong">
            BONK
            <T v="small" c={color.muted}>
              {'  '}Liquidity falls 50%
            </T>
          </T>
          <T v="data" c={d.word === 'ARMED' ? color.armed : color.muted} style={{ fontSize: 13 }} numberOfLines={1}>
            {d.line}
          </T>
        </View>
        <Flap word={d.word} fg={d.fg} />
      </View>
    </View>
  )
}

export default function Onboarding() {
  const { account, connect } = useMobileWallet()
  const { setOnboarded } = useSettings()
  const snack = useSnack()
  const insets = useSafeAreaInsets()
  const [busy, setBusy] = useState<'connect' | 'funds' | null>(null)
  const mins = Math.round(GRACE_MS / 60_000)

  return (
    <View style={{ flex: 1, backgroundColor: color.ground }}>
      <View style={[styles.shell, { paddingTop: insets.top + space(3) }]}>
        <T style={styles.wordmark} accessibilityRole="header">
          Failsafe
        </T>
        <T v="body" c={color.onShell}>
          An emergency exit for the tokens you hold.
        </T>
      </View>

      <ScrollView contentContainerStyle={{ padding: space(2), gap: space(3), paddingBottom: space(4) }}>
        <DemoRow />
        <View style={{ gap: space(2) }}>
          {[
            ['1', 'Set a guard on a token you hold and say what counts as danger.'],
            ['2', `When CoinGecko data shows it, you get ${mins} minutes to stop the rescue.`],
            ['3', 'Then the tokens move to your safe wallet. It is the only place they can go.'],
          ].map(([n, text]) => (
            <View key={n} style={{ flexDirection: 'row', gap: space(2) }}>
              <T v="dataStrong" c={color.shell} style={{ width: 16 }}>
                {n}
              </T>
              <T v="body" style={{ flex: 1 }}>
                {text}
              </T>
            </View>
          ))}
        </View>
        <BackendNotices />
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + space(2) }]}>
        {account ? (
          <>
            <T v="small" c={color.muted}>
              Connected <T v="data">{short(account.publicKey, 6)}</T> on devnet
            </T>
            <Button
              kind="tonal"
              label="Get test funds"
              icon="water-plus-outline"
              busy={busy === 'funds'}
              onPress={async () => {
                setBusy('funds')
                const r = await getTestFunds(account.publicKey)
                setBusy(null)
                snack(r.message)
              }}
            />
            <Button
              label="Go to the board"
              hint="Asks to send alerts when danger is detected"
              icon="arrow-right"
              onPress={async () => {
                await setupNotifications(true)
                setOnboarded(true)
                router.replace('/(tabs)')
              }}
            />
          </>
        ) : (
          <>
            <Button
              label="Connect wallet"
              icon="wallet-outline"
              busy={busy === 'connect'}
              onPress={async () => {
                setBusy('connect')
                try {
                  await connect()
                } catch (e) {
                  snack(humanError(e))
                } finally {
                  setBusy(null)
                }
              }}
            />
            <T v="small" c={color.muted} style={{ textAlign: 'center' }}>
              Uses Mobile Wallet Adapter. Failsafe never holds your keys.
            </T>
          </>
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  shell: { backgroundColor: color.shell, paddingHorizontal: space(2), paddingBottom: space(3), gap: space(0.5) },
  wordmark: { fontFamily: font.black, fontSize: 40, lineHeight: 48, color: color.onShell, letterSpacing: -1 },
  demo: { borderWidth: 1, borderColor: color.line, borderRadius: 12, overflow: 'hidden' },
  demoHead: { flexDirection: 'row', paddingHorizontal: space(2), minHeight: 32, alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  demoRow: { flexDirection: 'row', alignItems: 'center', minHeight: 72, paddingHorizontal: space(2), paddingVertical: space(1), backgroundColor: color.row },
  footer: { paddingHorizontal: space(2), paddingTop: space(2), gap: space(1.5), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
})
