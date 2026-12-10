/** Coin logos, motion helpers and the two risk visuals (gauge, holder bar). */
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'
import { Image } from 'expo-image'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { StyleSheet, View, type ViewStyle } from 'react-native'
import Animated, {
  Easing,
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import { HazardStrip } from './art'
import { T } from './text'
import { color, risk, space, type Risk, type TypeName } from './theme'

// ------------------------------------------------------------------ coin logo

const TINTS = ['#7FC8EA', '#F4C04E', '#5CD08B', '#C59BFF', '#FF9F7A', '#6FD6C8']

/** CoinGecko logo, or the symbol's initials on a tinted disc while it loads or when there is none. */
export function CoinLogo({
  uri,
  symbol,
  size = 40,
  ring,
}: {
  uri?: string | null
  symbol?: string
  size?: number
  ring?: string
}) {
  const [failed, setFailed] = useState(false)
  const s = (symbol ?? '?').toUpperCase()
  const tint = TINTS[[...s].reduce((a, ch) => a + ch.charCodeAt(0), 0) % TINTS.length]
  return (
    <View
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: tint + '26',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        },
        ring ? { borderWidth: 2, borderColor: ring } : null,
      ]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <T v="smallStrong" c={tint} style={{ fontSize: size * 0.34 }}>
        {s.slice(0, 2)}
      </T>
      {uri && !failed ? (
        <Image
          source={{ uri }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={200}
          onError={() => setFailed(true)}
          cachePolicy="memory-disk"
        />
      ) : null}
    </View>
  )
}

// ------------------------------------------------------------------ motion

/** Entrance: content is visible by default; motion only adds the rise. */
export function Rise({ children, i = 0, style }: { children: ReactNode; i?: number; style?: ViewStyle }) {
  const reduce = useReducedMotion()
  return (
    <Animated.View
      entering={
        reduce
          ? undefined
          : FadeInDown.duration(420)
              .delay(60 * i)
              .easing(Easing.out(Easing.exp))
      }
      style={style}
    >
      {children}
    </Animated.View>
  )
}

/** A figure that counts to its new value (ease-out, 700 ms). */
export function CountUp({
  value,
  format,
  v = 'hero',
  c = color.text,
}: {
  value: number
  format: (n: number) => string
  v?: TypeName
  c?: string
}) {
  const reduce = useReducedMotion()
  const [shown, setShown] = useState(value)
  const from = useRef(value)
  useEffect(() => {
    if (reduce || !Number.isFinite(value)) {
      from.current = value
      const id = requestAnimationFrame(() => setShown(value))
      return () => cancelAnimationFrame(id)
    }
    const start = from.current
    const t0 = Date.now()
    let id = 0
    const step = () => {
      const k = Math.min(1, (Date.now() - t0) / 700)
      const e = 1 - Math.pow(2, -10 * k)
      setShown(start + (value - start) * (k === 1 ? 1 : e))
      if (k < 1) id = requestAnimationFrame(step)
      else from.current = value
    }
    id = requestAnimationFrame(step)
    return () => cancelAnimationFrame(id)
  }, [value, reduce])
  return (
    <T v={v} c={c} accessibilityLabel={format(value)}>
      {format(shown)}
    </T>
  )
}

/** Soft rescue-orange glow that breathes behind an armed element. */
export function Pulse({
  active,
  children,
  radius = 20,
  style,
}: {
  active: boolean
  children: ReactNode
  radius?: number
  style?: ViewStyle
}) {
  const reduce = useReducedMotion()
  const a = useSharedValue(0)
  useEffect(() => {
    if (active && !reduce)
      a.value = withRepeat(withSequence(withTiming(1, { duration: 900 }), withTiming(0, { duration: 900 })), -1)
    else a.value = withTiming(active ? 0.6 : 0, { duration: 200 })
  }, [active, reduce, a])
  const glow = useAnimatedStyle(() => ({ opacity: 0.25 + a.value * 0.55, transform: [{ scale: 1 + a.value * 0.012 }] }))
  return (
    <View style={style}>
      {active ? (
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { borderRadius: radius, borderWidth: 2, borderColor: color.rescue }, glow]}
        />
      ) : null}
      {children}
    </View>
  )
}

// ------------------------------------------------------------------ risk visuals

/** Risk on the fixed three-step ramp, as hazard stripes that thicken with each step. */
export function RiskBand({ level }: { level: Risk }) {
  const steps: Risk[] = ['ok', 'caution', 'danger']
  return (
    <View style={{ gap: space(0.75) }} accessibilityRole="image" accessibilityLabel={`Risk: ${risk[level].label}`}>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {steps.map((s) => (
          <View key={s} style={{ flex: 1, opacity: s === level ? 1 : 0.22 }}>
            <HazardStrip level={risk[s].stripes} c={risk[s].fg} height={12} />
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row' }}>
        {steps.map((s) => (
          <T key={s} v="small" c={s === level ? risk[s].fg : color.faint} style={{ flex: 1, fontSize: 12 }}>
            {risk[s].label}
          </T>
        ))}
      </View>
    </View>
  )
}

/** How much the top 10 holders own, on a bar; stripes thicken with concentration. */
export function HolderBar({ pct }: { pct: number }) {
  const level: Risk = pct >= 80 ? 'danger' : pct >= 50 ? 'caution' : 'ok' // same 50% line as the setup warning
  const fg = risk[level].fg
  const clamped = Math.max(0, Math.min(100, pct))
  return (
    <View style={{ gap: space(1) }} accessibilityLabel={`Top 10 holders own ${pct.toFixed(0)} percent`}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <T v="small" c={color.muted}>
          Top 10 holders own
        </T>
        <T v="dataStrong" c={fg}>
          {pct.toFixed(1)}%
        </T>
      </View>
      <View style={styles.track}>
        <View style={{ width: `${clamped}%` }}>
          <HazardStrip level={risk[level].stripes} c={fg} height={10} />
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  track: { height: 10, borderRadius: 5, backgroundColor: color.surfaceHigh, overflow: 'hidden' },
})

/** Relay beacon: rings spread from the mast while the relay is on. */
export function Beacon({ active, c, size = 88 }: { active: boolean; c: string; size?: number }) {
  const reduce = useReducedMotion()
  const a = useSharedValue(0)
  useEffect(() => {
    a.value = 0
    if (active && !reduce) a.value = withRepeat(withTiming(1, { duration: 2200, easing: Easing.out(Easing.quad) }), -1)
  }, [active, reduce, a])
  const ring1 = useAnimatedStyle(() => ({
    opacity: active ? 0.6 * (1 - a.value) : 0,
    transform: [{ scale: 0.5 + a.value * 0.5 }],
  }))
  const ring2 = useAnimatedStyle(() => {
    const k = (a.value + 0.5) % 1
    return { opacity: active ? 0.6 * (1 - k) : 0, transform: [{ scale: 0.5 + k * 0.5 }] }
  })
  const ringBase = {
    position: 'absolute' as const,
    width: size,
    height: size,
    borderRadius: size / 2,
    borderWidth: 2,
    borderColor: c,
  }
  return (
    <View
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Animated.View style={[ringBase, ring1]} />
      <Animated.View style={[ringBase, ring2]} />
      <View
        style={{
          width: size * 0.5,
          height: size * 0.5,
          borderRadius: size * 0.25,
          backgroundColor: c + '26',
          borderWidth: 1,
          borderColor: c + '66',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <MaterialCommunityIcons name="access-point" size={size * 0.28} color={c} />
      </View>
    </View>
  )
}

// ------------------------------------------------------------------ identicon

const ID_TONES = [color.ice, color.safe, color.caution, '#C59BFF']

/** A wallet's face: a mirrored 5x5 pattern drawn from its address, the same on every device. */
export function Identicon({ address, size = 56 }: { address: string; size?: number }) {
  const codes = [...address].map((ch) => ch.charCodeAt(0))
  const tone = ID_TONES[codes.reduce((a, n) => a + n, 0) % ID_TONES.length]
  const cell = size / 7
  const cells: { x: number; y: number }[] = []
  for (let y = 0; y < 5; y++)
    for (let x = 0; x < 3; x++) {
      if ((codes[(y * 3 + x) % codes.length] + y) % 2 === 0) continue
      cells.push({ x, y })
      if (x < 2) cells.push({ x: 4 - x, y })
    }
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: color.surfaceTop,
        borderWidth: 2,
        borderColor: tone + '88',
        overflow: 'hidden',
      }}
    >
      {cells.map((c) => (
        <View
          key={`${c.x}-${c.y}`}
          style={{
            position: 'absolute',
            left: cell + c.x * cell,
            top: cell + c.y * cell,
            width: cell,
            height: cell,
            backgroundColor: tone,
            borderRadius: 2,
          }}
        />
      ))}
    </View>
  )
}

// ------------------------------------------------------------------ allocation

export const ALLOC_TONES = [color.ice, color.safe, color.caution, '#C59BFF', color.contour]

/** Stacked bar: each holding's share of the wallet's value. */
export function AllocationBar({ parts, height = 12 }: { parts: { key: string; share: number }[]; height?: number }) {
  return (
    <View
      style={{ flexDirection: 'row', height, borderRadius: height / 2, overflow: 'hidden', gap: 2 }}
      accessibilityElementsHidden
    >
      {parts.map((p, i) => (
        <View
          key={p.key}
          style={{ flex: Math.max(p.share, 0.015), backgroundColor: ALLOC_TONES[Math.min(i, ALLOC_TONES.length - 1)] }}
        />
      ))}
    </View>
  )
}
