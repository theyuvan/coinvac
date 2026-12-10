/**
 * One departure on the board: TIME | TOKEN · TRIGGER | STATUS.
 * Armed rows expand with the countdown, STOP and Details. Retired rows go grayscale.
 */
import { router } from 'expo-router'
import { Pressable, StyleSheet, View } from 'react-native'
import type { GuardAccount } from '@failsafe/core'
import { Button } from './ui/controls'
import { Flap } from './ui/flap'
import { T } from './ui/text'
import { color, space } from './ui/theme'
import { clock, useNow, proofLine, startedAt, statusWord, triggerSentence } from '@/lib/guards'
import { useWatchedToken } from '@/lib/queries'

export const COL_TIME = 64
export const COL_STATUS = 5 * 14 + 4 * 2 // five flap cells

export function BoardHeader() {
  return (
    <View style={[styles.row, styles.header]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <T v="column" c={color.faint} style={{ width: COL_TIME }}>
        TIME
      </T>
      <T v="column" c={color.faint} style={{ flex: 1 }}>
        TOKEN · TRIGGER
      </T>
      <T v="column" c={color.faint} style={{ width: COL_STATUS }}>
        STATUS
      </T>
    </View>
  )
}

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
  const word = statusWord(g, !!armed)
  const retired = word === 'OFF' || word === 'MOVED'
  const now = useNow(!!armed)

  const symbol = watched.data?.symbol?.toUpperCase() ?? g.watchMint.toBase58().slice(0, 4)
  const fg = word === 'ARMED' ? color.armed : word === 'MOVED' ? color.moved : word === 'OFF' ? color.retired : color.text
  const ink = retired ? color.retired : color.text
  const time = armed ? clock(armed.rescueAt - now) : startedAt(g.createdAt)

  return (
    <View style={[styles.wrap, armed && styles.armedWrap]}>
      <Pressable
        onPress={() => router.push({ pathname: '/guard/[id]', params: { id: g.address.toBase58() } })}
        android_ripple={{ color: '#FFFFFF14' }}
        accessibilityRole="button"
        accessibilityLabel={`${symbol}. ${triggerSentence(g.triggerKind, g.thresholdBps, g.windowSecs)}. Status ${word.toLowerCase()}${armed ? `, rescue in ${time}` : ''}. Open details.`}
        style={styles.row}
      >
        <T v={armed ? 'dataStrong' : 'data'} c={armed ? color.armed : retired ? color.retired : color.muted} style={{ width: COL_TIME }}>
          {time}
        </T>
        <View style={{ flex: 1, gap: 2, paddingRight: space(1) }}>
          <T v="bodyStrong" c={ink} numberOfLines={1}>
            {symbol}
            <T v="small" c={retired ? color.retired : color.muted}>
              {'  '}
              {triggerSentence(g.triggerKind, g.thresholdBps, g.windowSecs)}
            </T>
          </T>
          <T v="data" c={retired ? color.retired : armed ? color.armed : color.muted} numberOfLines={1} style={{ fontSize: 13 }}>
            {armed ? armed.reason : proofLine(g.triggerKind, watched.data)}
          </T>
        </View>
        <View style={{ width: COL_STATUS }}>
          <Flap word={word} fg={fg} />
        </View>
      </Pressable>
      {armed ? (
        <View style={styles.actions}>
          <T v="small" c={color.text} style={{ flex: 1 }}>
            Moves to your safe wallet at {new Date(armed.rescueAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.
          </T>
          <Button kind="text" label="Details" onPress={() => router.push({ pathname: '/guard/[id]', params: { id: g.address.toBase58() } })} />
          <Button kind="armed" label="STOP rescue" icon="hand-back-left-outline" busy={stopping} onPress={() => onStop(g)} />
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  armedWrap: { backgroundColor: '#FF8A1F14', borderColor: color.armed, borderWidth: 1, borderRadius: 12, marginVertical: space(1) },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 72, paddingHorizontal: space(2), paddingVertical: space(1) },
  header: { minHeight: 32, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space(1), paddingHorizontal: space(2), paddingBottom: space(1.5), flexWrap: 'wrap' },
})
