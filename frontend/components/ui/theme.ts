/**
 * Mountain rescue tokens. Glacier-night ground, snow text, rescue orange for the
 * primary action and anything armed, lichen green once funds are safe. See DESIGN.md.
 */
export const color = {
  // ground and surfaces (tonal tiers, M3 dark)
  ground: '#0B151E', // glacier night
  surface: '#121F2A', // rows, cards, nav bar
  surfaceHigh: '#192A38', // tonal buttons, inputs, selected
  surfaceTop: '#22374A', // pressed, chips
  line: '#24384A', // hairlines and borders
  contour: '#3C5A73', // topographic lines (drawn at low opacity)
  // ink
  text: '#EAF1F5', // snow
  muted: '#9DB0BF', // secondary text, 8:1 on ground
  faint: '#6B8194', // labels, disabled
  // world
  rescue: '#FF6A2B', // rescue orange: primary action, armed state
  onRescue: '#1C0A02',
  ice: '#7FC8EA', // price lines and data series
  safe: '#5CD08B', // lichen green: safe, moved, OK
  onSafe: '#04170C',
  caution: '#F4C04E', // the middle step of the risk ramp
  retired: '#748391', // cancelled / closed: slate
  error: '#FF6B5E',
} as const

/** Fixed three-step risk ramp, used for every warning in the app. */
export const risk = {
  ok: { fg: color.safe, label: 'Low risk', short: 'OK', stripes: 0 },
  caution: { fg: color.caution, label: 'Caution', short: 'CAUTION', stripes: 1 },
  danger: { fg: color.rescue, label: 'High risk', short: 'DANGER', stripes: 2 },
} as const
export type Risk = keyof typeof risk

export const space = (n: number) => n * 8
export const radius = { sm: 8, md: 14, lg: 20, xl: 28, pill: 999 } as const

export const font = {
  regular: 'Barlow_400Regular',
  medium: 'Barlow_500Medium',
  semibold: 'Barlow_600SemiBold',
  bold: 'Barlow_700Bold',
  condensed: 'BarlowCondensed_600SemiBold',
  condensedBold: 'BarlowCondensed_700Bold',
} as const

/** Material 3 type scale in sp (React Native scales by the user's font size). */
export const type = {
  hero: { fontFamily: font.semibold, fontSize: 44, lineHeight: 52, letterSpacing: -0.8 },
  display: { fontFamily: font.semibold, fontSize: 34, lineHeight: 40, letterSpacing: -0.5 },
  headline: { fontFamily: font.bold, fontSize: 24, lineHeight: 30, letterSpacing: -0.2 },
  title: { fontFamily: font.semibold, fontSize: 18, lineHeight: 24 },
  body: { fontFamily: font.regular, fontSize: 16, lineHeight: 24 },
  bodyStrong: { fontFamily: font.semibold, fontSize: 16, lineHeight: 22 },
  small: { fontFamily: font.regular, fontSize: 14, lineHeight: 20 },
  smallStrong: { fontFamily: font.semibold, fontSize: 14, lineHeight: 20 },
  label: {
    fontFamily: font.condensed,
    fontSize: 13,
    lineHeight: 16,
    letterSpacing: 1.1,
    textTransform: 'uppercase' as const,
  },
  button: { fontFamily: font.bold, fontSize: 15, lineHeight: 20, letterSpacing: 0.2 },
  data: { fontFamily: font.medium, fontSize: 15, lineHeight: 20 },
  dataStrong: { fontFamily: font.bold, fontSize: 16, lineHeight: 22 },
} as const
export type TypeName = keyof typeof type

export const MIN_TARGET = 48

/** Material motion: emphasized decelerate for entrances, standard for state changes. */
export const motion = { short: 180, medium: 320, long: 520 } as const
