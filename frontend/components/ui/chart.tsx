/**
 * The ridge chart, the world's signature: price drawn as a ridge silhouette, with
 * the guard's trigger as a hazard-striped fall zone beneath it.
 */
import { useEffect, useMemo, useState } from 'react'
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native'
import Animated, {
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Circle, Defs, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import { HazardDef } from './art'
import { T } from './text'
import { color, space } from './theme'

export interface Pt {
  t: number
  v: number
}

const APath = Animated.createAnimatedComponent(Path)

/** Catmull-Rom through the points, as cubic Béziers. */
function smooth(xy: [number, number][]): string {
  if (!xy.length) return ''
  let d = `M${xy[0][0].toFixed(1)} ${xy[0][1].toFixed(1)}`
  for (let i = 0; i < xy.length - 1; i++) {
    const p0 = xy[i - 1] ?? xy[i]
    const p1 = xy[i]
    const p2 = xy[i + 1]
    const p3 = xy[i + 2] ?? p2
    const c1x = p1[0] + (p2[0] - p0[0]) / 6
    const c1y = p1[1] + (p2[1] - p0[1]) / 6
    const c2x = p2[0] - (p3[0] - p1[0]) / 6
    const c2y = p2[1] - (p3[1] - p1[1]) / 6
    d += `C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`
  }
  return d
}

function geometry(points: Pt[], w: number, h: number, pad: { t: number; b: number }, floor?: number | null) {
  const vs = points.map((p) => p.v)
  let lo = Math.min(...vs)
  let hi = Math.max(...vs)
  // the floor joins the y-range only when it sits near the price action; otherwise it is pinned to the bottom edge
  const near = floor !== undefined && floor !== null && Number.isFinite(floor) && floor >= lo - (hi - lo) * 1.5
  if (near) lo = Math.min(lo, floor!)
  if (hi === lo) {
    hi *= 1.01
    lo *= 0.99
  }
  const span = hi - lo
  lo -= span * 0.06
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (h - pad.t - pad.b)
  const x = (i: number) => (points.length < 2 ? w / 2 : (i / (points.length - 1)) * (w - 10))
  const xy = points.map((p, i) => [x(i), y(p.v)] as [number, number])
  const line = smooth(xy)
  const len = xy.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - xy[i - 1][0], p[1] - xy[i - 1][1]) : 0), 0) * 1.08
  const end = xy[xy.length - 1]
  const fy = floor !== undefined && floor !== null && Number.isFinite(floor) ? (near ? y(floor) : h - 14) : null
  return { xy, line, area: `${line}L${w} ${end[1].toFixed(1)}L${w} ${h}L0 ${h}Z`, y, len, fy, pinned: !near }
}

/**
 * Full ridge chart with drag-to-read. `floor` is the trigger level in the same
 * unit as the points; below it is the fall zone.
 */
export function RidgeChart({
  points,
  height = 200,
  floor,
  floorLabel,
  fmt,
  tone = color.ice,
}: {
  points: Pt[]
  height?: number
  floor?: number | null
  floorLabel?: string
  fmt: (v: number) => string
  tone?: string
}) {
  const [w, setW] = useState(0)
  const [hover, setHover] = useState<number | null>(null)
  const reduce = useReducedMotion()
  const g = useMemo(
    () => (w && points.length > 1 ? geometry(points, w, height, { t: 16, b: 8 }, floor) : null),
    [points, w, height, floor],
  )

  const draw = useSharedValue(0)
  useEffect(() => {
    if (!g) return
    draw.value = reduce ? 1 : 0
    if (!reduce) draw.value = withTiming(1, { duration: 900, easing: Easing.out(Easing.exp) })
  }, [g, reduce, draw])
  const lineProps = useAnimatedProps(() => ({ strokeDashoffset: (g?.len ?? 0) * (1 - draw.value) }))

  const onLayout = (e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)
  const pick = (x: number) => {
    if (!g) return
    const i = Math.round((x / w) * (points.length - 1))
    setHover(Math.max(0, Math.min(points.length - 1, i)))
  }

  const last = g?.xy[g.xy.length - 1]
  const hi = points.length ? points.reduce((a, b) => (b.v > a.v ? b : a)) : null
  const lo = points.length ? points.reduce((a, b) => (b.v < a.v ? b : a)) : null
  const fy = g ? g.fy : null
  const h = hover !== null && g ? { p: points[hover], xy: g.xy[hover] } : null

  return (
    <View
      onLayout={onLayout}
      style={{ height }}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={(e) => pick(e.nativeEvent.locationX)}
      onResponderMove={(e) => pick(e.nativeEvent.locationX)}
      onResponderRelease={() => setHover(null)}
      onResponderTerminate={() => setHover(null)}
      accessibilityRole="image"
      accessibilityLabel={
        points.length && hi && lo
          ? `Price chart. Now ${fmt(points[points.length - 1].v)}, high ${fmt(hi.v)}, low ${fmt(lo.v)}${floor ? `. ${floorLabel ?? 'Trigger'} at ${fmt(floor)}` : ''}.`
          : 'Price chart loading'
      }
    >
      {g ? (
        <Svg width={w} height={height}>
          <Defs>
            <LinearGradient id="ridgeFill" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#2B465E" stopOpacity="1" />
              <Stop offset="0.55" stopColor="#1C3044" stopOpacity="1" />
              <Stop offset="1" stopColor={color.surface} stopOpacity="1" />
            </LinearGradient>
            <HazardDef id="fall" c={color.rescue} gap={9} alpha={0.4} />
          </Defs>
          <Path d={g.area} fill="url(#ridgeFill)" />
          {fy !== null ? (
            <>
              <Rect x={0} y={fy} width={w} height={Math.max(0, height - fy)} fill="url(#fall)" />
              <Line x1={0} x2={w} y1={fy} y2={fy} stroke={color.rescue} strokeWidth={1.2} strokeDasharray="5 4" />
            </>
          ) : null}
          <APath
            d={g.line}
            stroke={tone}
            strokeWidth={2.2}
            fill="none"
            strokeLinejoin="round"
            strokeLinecap="round"
            strokeDasharray={`${g.len} ${g.len}`}
            animatedProps={lineProps}
          />
          {h ? (
            <>
              <Line
                x1={h.xy[0]}
                x2={h.xy[0]}
                y1={0}
                y2={height}
                stroke={color.text}
                strokeOpacity={0.35}
                strokeWidth={1}
              />
              <Circle cx={h.xy[0]} cy={h.xy[1]} r={5} fill={color.ground} stroke={tone} strokeWidth={2} />
            </>
          ) : last ? (
            <>
              <Circle cx={last[0] - 2} cy={last[1]} r={9} fill={tone} opacity={0.2} />
              <Circle cx={last[0] - 2} cy={last[1]} r={4} fill={tone} />
            </>
          ) : null}
        </Svg>
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.skeleton]} />
      )}
      {h ? (
        <View
          style={[styles.tip, { left: Math.min(Math.max(h.xy[0] - 70, 0), Math.max(0, w - 140)) }]}
          pointerEvents="none"
        >
          <T v="dataStrong">{fmt(h.p.v)}</T>
          <T v="small" c={color.muted} style={{ fontSize: 12 }}>
            {new Date(h.p.t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
          </T>
        </View>
      ) : fy !== null && floorLabel ? (
        <View style={[styles.floorTag, { top: Math.min(Math.max(fy - 26, 0), height - 24) }]} pointerEvents="none">
          <T v="label" c={color.rescue} style={{ fontSize: 11 }}>
            {g?.pinned ? floorLabel.replace(' here', ' below this range') : floorLabel}
          </T>
        </View>
      ) : null}
    </View>
  )
}

/** Miniature ridge for list rows; the fall zone shows as a stripe band at the floor. */
export function RidgeSpark({
  points,
  width = 84,
  height = 36,
  floor,
  tone = color.ice,
}: {
  points: Pt[]
  width?: number
  height?: number
  floor?: number | null
  tone?: string
}) {
  const g = useMemo(
    () => (points.length > 1 ? geometry(points, width, height, { t: 3, b: 3 }, floor) : null),
    [points, width, height, floor],
  )
  if (!g) return <View style={{ width, height, borderRadius: 6, backgroundColor: color.surfaceHigh, opacity: 0.6 }} />
  const fy = g.fy
  const id = `sf${tone.slice(1)}`
  const last = g.xy[g.xy.length - 1]
  return (
    <Svg width={width} height={height} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#2B465E" stopOpacity="1" />
          <Stop offset="1" stopColor="#1A2C3D" stopOpacity="1" />
        </LinearGradient>
        <HazardDef id="sfall" c={color.rescue} gap={5} alpha={0.4} />
      </Defs>
      <Path d={g.area} fill={`url(#${id})`} />
      {fy !== null ? <Rect x={0} y={fy} width={width} height={Math.max(0, height - fy)} fill="url(#sfall)" /> : null}
      <Path d={g.line} stroke={tone} strokeWidth={1.6} fill="none" strokeLinejoin="round" />
      <Circle cx={last[0] - 1.5} cy={last[1]} r={2.4} fill={tone} />
    </Svg>
  )
}

const styles = StyleSheet.create({
  skeleton: { backgroundColor: color.surface, borderRadius: 12, opacity: 0.6 },
  tip: {
    position: 'absolute',
    top: 0,
    width: 140,
    paddingHorizontal: space(1.25),
    paddingVertical: space(0.75),
    borderRadius: 10,
    backgroundColor: color.surfaceTop,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  floorTag: {
    position: 'absolute',
    right: 0,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: color.ground + 'CC',
  },
})
