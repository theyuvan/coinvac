/**
 * One guard as a wallet row: logo, symbol and trigger, a miniature ridge with its
 * fall line, value and status. An armed row breathes orange and shows STOP.
 */
import { router } from 'expo-router'
import { Pressable, StyleSheet, View } from 'react-native'
import type { GuardAccount } from '@failsafe/core'
import { CoinLogo, Pulse } from './ui/bits'
import { RidgeSpark } from './ui/chart'
import { Button, StatusPill } from './ui/controls'
import { T } from './ui/text'
import { color, radius, space } from './ui/theme'
import { clock, fallFloor, statusLabel, statusTone, statusWord, triggerSentence, useMoney, useNow } from '@/lib/guards'
import { useMintDecimals, usePriceSeries, useWatchedToken } from '@/lib/queries'
import { useSeenStatus } from '@/lib/seen'

export function GuardRow({
  g,
  armed,
  onStop,
  stopping,
}: {
  g: GuardAccount
  armed?: { reason: string; rescueAt: number }
  onStop: (g: GuardAccount) => void
  stopping?: boolean
}) {
  const watched = useWatchedToken(g.watchMint.toBase58())
  const series = usePriceSeries(watched.data?.topPool, '1D')
  const decimals = useMintDecimals(g.mint)
  const money = useMoney()
  const word = statusWord(g, !!armed)
  const tone = statusTone(word)
  const retired = word === 'OFF' || word === 'MOVED'
  const now = useNow(!!armed)

  const t = watched.data
  const symbol = t?.symbol?.toUpperCase() ?? g.watchMint.toBase58().slice(0, 4)
  const units = decimals.data !== undefined ? Number(g.amount) / 10 ** decimals.data : null
  const value = units !== null && t?.priceUsd ? units * t.priceUsd : null
  const pts = series.data?.points ?? []
  const floor = fallFloor(g.triggerKind, g.thresholdBps, t?.priceUsd)
  const seen = useSeenStatus(g.address.toBase58(), word)
  const open = () => {
    seen.markSeen()
    router.push({ pathname: '/guard/[id]', params: { id: g.address.toBase58() } })
  }

  return (
    <Pulse active={!!armed} radius={radius.lg}>
      <View
        style={[
          styles.card,
          armed && styles.armed,
          seen.changed && !armed && { borderColor: tone, borderWidth: 1.5, backgroundColor: tone + '14' },
          retired && !seen.changed && { opacity: 0.72 },
        ]}
      >
        <Pressable
          onPress={open}
          android_ripple={{ color: '#FFFFFF12' }}
          accessibilityRole="button"
          accessibilityLabel={`${symbol}. ${triggerSentence(g.triggerKind, g.thresholdBps, g.windowSecs)}. ${statusLabel[word]}${armed ? `, moves in ${clock(armed.rescueAt - now)}` : ''}. Open details.`}
          style={styles.row}
        >
          <CoinLogo uri={t?.imageUrl} symbol={symbol} size={44} ring={armed ? color.rescue : undefined} />
          <View style={{ flex: 1, gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(1) }}>
              <T v="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
                {symbol}
              </T>
              <StatusPill label={statusLabel[word]} c={tone} solid={seen.changed && !armed} />
              {seen.changed && !armed ? (
                <T v="label" c={tone} style={{ fontSize: 11 }}>
                  New
                </T>
              ) : null}
            </View>
            <T v="small" c={color.muted} numberOfLines={1}>
              {armed ? armed.reason : triggerSentence(g.triggerKind, g.thresholdBps, g.windowSecs)}
            </T>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 4 }}>
            <RidgeSpark
              points={pts}
              floor={retired ? null : floor}
              tone={retired ? color.retired : color.ice}
              width={76}
              height={30}
            />
            <T v="dataStrong" c={retired ? color.retired : color.text}>
              {value !== null ? money(value, true) : '—'}
            </T>
          </View>
        </Pressable>
        {armed ? (
          <View style={styles.armedBar}>
            <View style={{ flex: 1 }}>
              <T v="label" c={color.rescue}>
                Moves in
              </T>
              <T v="headline" c={color.rescue}>
                {clock(armed.rescueAt - now)}
              </T>
            </View>
            <Button kind="tonal" label="Details" onPress={open} />
            <Button
              kind="armed"
              label="STOP"
              icon="hand-back-left-outline"
              busy={stopping}
              onPress={() => onStop(g)}
              hint="Stops this rescue and keeps the funds where they are"
            />
          </View>
        ) : null}
      </View>
    </Pulse>
  )
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    overflow: 'hidden',
  },
  armed: { backgroundColor: '#2A1A14' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(1.5),
    minHeight: 80,
    paddingHorizontal: space(2),
    paddingVertical: space(1.5),
  },
  armedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(1),
    paddingHorizontal: space(2),
    paddingBottom: space(2),
  },
})
