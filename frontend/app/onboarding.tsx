import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { router } from 'expo-router'
import { useEffect, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { BackendNotices } from '@/components/backend-notices'
import { Contours, Mark, RidgeScene } from '@/components/ui/art'
import { CoinLogo, Pulse, Rise } from '@/components/ui/bits'
import { RidgeSpark, type Pt } from '@/components/ui/chart'
import { useSnack } from '@/components/ui/chrome'
import { Button, Icon, StatusPill, type IconName } from '@/components/ui/controls'
import { T } from '@/components/ui/text'
import { color, radius, space } from '@/components/ui/theme'
import { GRACE_MS } from '@/lib/config'
import { getTestFunds } from '@/lib/funds'
import { setupNotifications } from '@/lib/notify'
import { short } from '@/lib/guards'
import { useSettings } from '@/lib/settings'
import { humanError } from '@/lib/tx'

// Example data for the demo row only (labelled "Example" on screen).
const calm: Pt[] = [5, 5.2, 5.1, 5.4, 5.3, 5.6, 5.5, 5.8, 5.7, 5.9].map((v, t) => ({ t, v }))
const crash: Pt[] = [5, 5.2, 5.1, 5.4, 5.3, 5.6, 4.1, 3.0, 2.2, 1.9].map((v, t) => ({ t, v }))

const DEMO: { label: string; tone: string; line: string; pts: Pt[]; armed?: boolean }[] = [
  { label: 'Watching', tone: color.ice, line: 'Liquidity falls 50% within 1 h', pts: calm },
  { label: 'Armed', tone: color.rescue, line: 'Liquidity −62% in 40 min · moves in 04:59', pts: crash, armed: true },
  { label: 'Moved', tone: color.safe, line: 'In your safe wallet at 09:46', pts: crash },
]

/** One example guard that plays the whole story: watching, danger with time to stop, moved. */
function DemoRow() {
  const [i, setI] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setI((n) => (n + 1) % DEMO.length), 2800)
    return () => clearInterval(t)
  }, [])
  const d = DEMO[i]
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Pulse active={!!d.armed} radius={radius.lg}>
        <View style={[styles.demo, d.armed && { backgroundColor: '#2A1A14' }]}>
          <CoinLogo
            uri="https://coin-images.coingecko.com/coins/images/28600/large/bonk.jpg"
            symbol="BONK"
            size={44}
            ring={d.armed ? color.rescue : undefined}
          />
          <View style={{ flex: 1, gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(1) }}>
              <T v="bodyStrong">BONK</T>
              <StatusPill label={d.label} c={d.tone} />
            </View>
            <T v="small" c={d.armed ? color.rescue : color.muted} numberOfLines={1}>
              {d.line}
            </T>
          </View>
          <RidgeSpark
            points={d.pts}
            floor={d.label === 'Watching' ? 2.8 : null}
            tone={d.armed ? color.rescue : d.label === 'Moved' ? color.retired : color.ice}
            width={72}
            height={32}
          />
        </View>
      </Pulse>
      <T v="label" c={color.faint} style={{ fontSize: 11, marginTop: space(0.75), textAlign: 'right' }}>
        Example
      </T>
    </View>
  )
}

function StepLine({ icon, tint, title, text }: { icon: IconName; tint: string; title: string; text: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: space(2), alignItems: 'flex-start' }}>
      <View style={[styles.disc, { backgroundColor: tint + '22' }]}>
        <Icon name={icon} size={22} c={tint} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="bodyStrong">{title}</T>
        <T v="small" c={color.muted}>
          {text}
        </T>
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
      <ScrollView contentContainerStyle={{ paddingBottom: space(3) }}>
        <View style={[styles.hero, { paddingTop: insets.top + space(2) }]}>
          <Contours opacity={0.45} />
          <Rise>
            <View
              style={{ flexDirection: 'row', alignItems: 'center', gap: space(1.5), paddingHorizontal: space(2.5) }}
            >
              <Mark size={44} />
              <T v="display" accessibilityRole="header">
                Failsafe
              </T>
            </View>
          </Rise>
          <Rise i={1}>
            <T
              v="title"
              c={color.muted}
              style={{ paddingHorizontal: space(2.5), marginTop: space(1.5), fontFamily: 'Barlow_500Medium' }}
            >
              A rescue team for the tokens you hold. It acts when you can’t.
            </T>
          </Rise>
          <RidgeScene height={170} />
        </View>

        <View style={{ padding: space(2.5), gap: space(3) }}>
          <Rise i={2}>
            <DemoRow />
          </Rise>
          <View style={{ gap: space(2.5) }}>
            <StepLine
              icon="shield-plus-outline"
              tint={color.ice}
              title="Set a guard"
              text="Pick a token you hold and say what counts as danger."
            />
            <StepLine
              icon="timer-sand"
              tint={color.rescue}
              title={`${mins} minutes to stop it`}
              text="When CoinGecko data shows the danger, you get an alert and time to say STOP."
            />
            <StepLine
              icon="lifebuoy"
              tint={color.safe}
              title="Moved to your safe wallet"
              text="The only place the tokens can go. Nobody else holds your keys."
            />
          </View>
          <BackendNotices />
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + space(2) }]}>
        {account ? (
          <>
            <T v="small" c={color.muted} style={{ textAlign: 'center' }}>
              Connected <T v="smallStrong">{short(account.publicKey, 6)}</T> on devnet
            </T>
            <View style={{ flexDirection: 'row', gap: space(1.5) }}>
              <Button
                kind="tonal"
                label="Test funds"
                icon="water-plus-outline"
                busy={busy === 'funds'}
                style={{ flex: 1 }}
                big
                onPress={async () => {
                  setBusy('funds')
                  const r = await getTestFunds(account.publicKey)
                  setBusy(null)
                  snack(r.message)
                }}
              />
              <Button
                label="Continue"
                hint="Asks to send alerts when danger is detected"
                icon="arrow-right"
                style={{ flex: 1.3 }}
                big
                onPress={async () => {
                  await setupNotifications(true)
                  setOnboarded(true)
                  router.replace('/(tabs)')
                }}
              />
            </View>
          </>
        ) : (
          <>
            <Button
              label="Connect wallet"
              icon="wallet-outline"
              big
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
  hero: {
    backgroundColor: '#0E1C28',
    overflow: 'hidden',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  demo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(1.5),
    minHeight: 80,
    paddingHorizontal: space(2),
    borderRadius: radius.lg,
    backgroundColor: color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  disc: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  footer: {
    paddingHorizontal: space(2),
    paddingTop: space(2),
    gap: space(1.5),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line,
    backgroundColor: color.surface,
  },
})
