/**
 * Signature move: a split-flap status cell. When the word changes, each
 * character steps through flaps, 90 ms per frame, no easing, then lands.
 * Reduced motion: lands at once.
 */
import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, StyleSheet, View } from 'react-native'
import { T } from './text'
import { color, font, radius } from './theme'

const FRAME_MS = 90
const FRAMES = 5
const FLAPS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'

export type FlapSize = 'row' | 'large'

export function Flap({
  word,
  width = 5,
  fg = color.text,
  bg = color.ground,
  size = 'row',
}: {
  word: string
  width?: number
  fg?: string
  bg?: string
  size?: FlapSize
}) {
  const target = word.toUpperCase().padEnd(width, ' ').slice(0, width)
  const [shown, setShown] = useState(target)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    let cancelled = false
    if (timer.current) clearInterval(timer.current)
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled) return
      if (reduce) return setShown(target)
      let frame = 0
      timer.current = setInterval(() => {
        frame++
        if (frame >= FRAMES) {
          clearInterval(timer.current!)
          timer.current = null
          return setShown(target)
        }
        setShown((prev) =>
          target
            .split('')
            .map((ch, i) => {
              if (prev[i] === ch && frame > 1) return ch
              if (ch === ' ') return frame < FRAMES - 1 ? FLAPS[(i * 7 + frame * 11) % FLAPS.length] : ' '
              // land the character on a staggered frame so the word settles left to right
              return frame >= FRAMES - 1 - (i % 2) ? ch : FLAPS[(FLAPS.indexOf(ch) + frame * 5 + i) % FLAPS.length]
            })
            .join(''),
        )
      }, FRAME_MS)
    })
    return () => {
      cancelled = true
      if (timer.current) clearInterval(timer.current)
    }
  }, [target])

  const s = size === 'large' ? large : rowSize
  return (
    <View
      style={styles.wrap}
      accessible
      accessibilityRole="text"
      accessibilityLabel={`Status ${word.toLowerCase()}`}
      accessibilityLiveRegion="polite"
    >
      {shown.split('').map((ch, i) => (
        <View key={i} style={[styles.cell, s.cell, { backgroundColor: bg }]}>
          <T style={[s.char, { color: fg }]}>{ch}</T>
          <View style={[styles.seam, { backgroundColor: color.ground }]} />
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', gap: 2 },
  cell: { alignItems: 'center', justifyContent: 'center', borderRadius: radius.cell, overflow: 'hidden' },
  seam: { position: 'absolute', left: 0, right: 0, top: '50%', height: 1, opacity: 0.55 },
})
const rowSize = StyleSheet.create({
  cell: { width: 14, height: 24 },
  char: { fontFamily: font.monoBold, fontSize: 14, lineHeight: 18 },
})
const large = StyleSheet.create({
  cell: { width: 32, height: 48 },
  char: { fontFamily: font.monoBold, fontSize: 30, lineHeight: 36 },
})
