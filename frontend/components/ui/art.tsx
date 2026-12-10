/**
 * Authored artwork for the Mountain rescue world: topographic contours, hazard
 * stripes, the rescue ridge illustration and the app mark. All vector, no rasters.
 */
import { StyleSheet, View, type ViewStyle } from 'react-native'
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Pattern, Rect, Stop } from 'react-native-svg'
import { color } from './theme'

// ------------------------------------------------------------------ contours

type Peak = { x: number; y: number; rings: number; r0: number; step: number; seed: number }

function ring(p: Peak, k: number): string {
  const r = p.r0 + k * p.step
  const n = 72
  let d = ''
  for (let i = 0; i <= n; i++) {
    const th = (i / n) * Math.PI * 2
    const w =
      1 +
      0.13 * Math.sin(3 * th + p.seed + k * 0.55) +
      0.07 * Math.sin(5 * th + 1.3 * p.seed + k * 0.9) +
      0.04 * Math.sin(9 * th + k)
    const x = p.x + Math.cos(th) * r * w * 1.25
    const y = p.y + Math.sin(th) * r * w
    d += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`
  }
  return d + 'Z'
}

const PEAKS: Peak[] = [
  { x: 330, y: 40, rings: 11, r0: 10, step: 17, seed: 0.4 },
  { x: 40, y: 290, rings: 8, r0: 14, step: 19, seed: 2.1 },
]
const CONTOURS = PEAKS.flatMap((p) =>
  Array.from({ length: p.rings }, (_, k) => ({ d: ring(p, k), index: k % 5 === 4 })),
)

/** Topographic contour lines, filling their parent. Every fifth line is an index contour. */
export function Contours({ opacity = 0.32, style }: { opacity?: number; style?: ViewStyle }) {
  return (
    <View style={[StyleSheet.absoluteFill, style]} pointerEvents="none" importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height="100%" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice">
        <G opacity={opacity} fill="none">
          {CONTOURS.map((c, i) => (
            <Path key={i} d={c.d} stroke={color.contour} strokeWidth={c.index ? 1.4 : 0.7} />
          ))}
        </G>
      </Svg>
    </View>
  )
}

// ------------------------------------------------------------------ hazard

/** Diagonal hazard-stripe pattern definition. Reference it with fill="url(#<id>)". */
export function HazardDef({
  id,
  c = color.rescue,
  gap = 8,
  alpha = 0.55,
}: {
  id: string
  c?: string
  gap?: number
  alpha?: number
}) {
  return (
    <Pattern id={id} patternUnits="userSpaceOnUse" width={gap} height={gap} patternTransform="rotate(45)">
      <Rect width={gap / 2.4} height={gap} fill={c} opacity={alpha} />
    </Pattern>
  )
}

/** A strip of hazard stripes; density follows the risk step (0 none, 1 sparse, 2 dense). */
export function HazardStrip({ level, height = 6, c }: { level: 0 | 1 | 2; height?: number; c: string }) {
  if (!level) return <View style={{ height, borderRadius: height / 2, backgroundColor: c, opacity: 0.85 }} />
  const id = `hz${level}${c.slice(1)}`
  return (
    <View style={{ height, borderRadius: height / 2, overflow: 'hidden', backgroundColor: c + '33' }}>
      <Svg width="100%" height={height}>
        <Defs>
          <HazardDef id={id} c={c} gap={level === 2 ? 6 : 10} alpha={1} />
        </Defs>
        <Rect width="100%" height={height} fill={`url(#${id})`} />
      </Svg>
    </View>
  )
}

// ------------------------------------------------------------------ illustration

/**
 * Rescue ridge: three layered ranges at night, a summit flag in rescue orange,
 * and a dashed rope down to a safe hut in lichen green.
 */
export function RidgeScene({
  height = 180,
  variant = 'empty',
}: {
  height?: number
  variant?: 'empty' | 'safe' | 'relay'
}) {
  const accent = variant === 'safe' ? color.safe : color.rescue
  return (
    <View style={{ height }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <Svg width="100%" height={height} viewBox="0 0 360 180" preserveAspectRatio="xMidYMax slice">
        <Defs>
          <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={color.surfaceHigh} stopOpacity="0" />
            <Stop offset="1" stopColor={color.surfaceHigh} stopOpacity="0.9" />
          </LinearGradient>
          <LinearGradient id="far" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#2A4258" />
            <Stop offset="1" stopColor="#1A2B3A" />
          </LinearGradient>
          <LinearGradient id="near" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#1E3244" />
            <Stop offset="1" stopColor={color.surface} />
          </LinearGradient>
          <HazardDef id="scree" c={accent} gap={7} alpha={0.35} />
        </Defs>
        <Rect width="360" height="180" fill="url(#sky)" />
        {/* stars */}
        {[
          [40, 22],
          [92, 40],
          [150, 14],
          [270, 30],
          [318, 12],
          [214, 46],
        ].map(([x, y], i) => (
          <Circle key={i} cx={x} cy={y} r={i % 2 ? 1 : 1.4} fill={color.text} opacity={0.5} />
        ))}
        {/* far range */}
        <Path
          d="M0 120 L48 84 L80 100 L130 52 L170 88 L208 70 L250 96 L296 58 L360 104 L360 180 L0 180Z"
          fill="url(#far)"
        />
        {/* snow caps */}
        <Path d="M130 52 L118 63 L126 61 L132 67 L138 60 L144 64Z" fill={color.text} opacity={0.75} />
        <Path d="M296 58 L285 68 L292 66 L298 71 L303 65 L309 68Z" fill={color.text} opacity={0.6} />
        {/* near range with scree slope (hazard) */}
        <Path d="M0 150 L60 116 L104 132 L176 92 L236 128 L292 110 L360 140 L360 180 L0 180Z" fill="url(#near)" />
        <Path d="M176 92 L236 128 L214 136 L176 112Z" fill="url(#scree)" />
        {/* rope from summit to hut */}
        <Path
          d="M176 92 C 200 118, 250 120, 292 132"
          stroke={color.text}
          strokeOpacity={0.55}
          strokeWidth={1.4}
          strokeDasharray="4 4"
          fill="none"
        />
        {/* summit flag */}
        <Line x1="176" y1="92" x2="176" y2="66" stroke={color.text} strokeWidth={1.6} />
        <Path d="M176 66 L196 72 L176 79Z" fill={accent} />
        {/* hut */}
        <Path d="M282 136 L292 126 L302 136 L302 146 L282 146Z" fill={color.safe} />
        <Rect x="289" y="139" width="6" height="7" fill={color.onSafe} />
        {/* foreground */}
        <Path d="M0 166 L90 150 L170 162 L260 152 L360 164 L360 180 L0 180Z" fill={color.ground} />
      </Svg>
    </View>
  )
}

/** App mark: a rescue-orange tile with a ridge and a summit flag. */
export function Mark({ size = 40 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40">
      <Rect width="40" height="40" rx="11" fill={color.rescue} />
      <Path d="M6 29 L15 18 L20 23 L26 13 L34 29Z" fill={color.onRescue} />
      <Line x1="26" y1="13" x2="26" y2="6" stroke={color.onRescue} strokeWidth="1.8" />
      <Path d="M26 6 L32 8 L26 10.5Z" fill={color.text} />
    </Svg>
  )
}
