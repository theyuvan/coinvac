/**
 * Departure Board tokens. One 8 dp grid, one fixed risk ramp, state colour only
 * where it means something. See DESIGN.md.
 */
export const color = {
  // world
  shell: '#FFC917', // signal yellow: top bar, FAB, primary action
  onShell: '#0B1A2B',
  ground: '#0B1A2B', // board navy
  row: '#11233A', // board row / card surface
  rowHigh: '#17304D', // pressed / selected row
  line: '#223B5A', // hairlines, cell borders
  text: '#F4F1E8', // warm paper
  muted: '#A3AFBF', // secondary text, 7.4:1 on ground
  faint: '#6E7D91', // column labels, disabled
  // state (only where it means something)
  armed: '#FF8A1F',
  onArmed: '#1A0E02',
  moved: '#2FBF71',
  onMoved: '#04170C',
  retired: '#7C8693', // cancelled / closed: grayscale
  error: '#FF6B5E',
} as const

/** Fixed three-step risk ramp, used for every warning in the app. */
export const risk = {
  ok: { fg: color.moved, label: 'OK' },
  caution: { fg: color.shell, label: 'CAUTION' },
  danger: { fg: color.armed, label: 'DANGER' },
} as const
export type Risk = keyof typeof risk

export const space = (n: number) => n * 8
export const radius = { cell: 4, card: 12, pill: 999 } as const

export const font = {
  regular: 'Overpass_400Regular',
  medium: 'Overpass_600SemiBold',
  bold: 'Overpass_700Bold',
  black: 'Overpass_800ExtraBold',
  mono: 'OverpassMono_400Regular',
  monoBold: 'OverpassMono_700Bold',
} as const

/** Material 3 type scale in sp (React Native scales by the user's font size). */
export const type = {
  display: { fontFamily: font.monoBold, fontSize: 44, lineHeight: 52, letterSpacing: -1 },
  headline: { fontFamily: font.bold, fontSize: 24, lineHeight: 32 },
  title: { fontFamily: font.bold, fontSize: 18, lineHeight: 24 },
  body: { fontFamily: font.regular, fontSize: 16, lineHeight: 24 },
  bodyStrong: { fontFamily: font.medium, fontSize: 16, lineHeight: 24 },
  small: { fontFamily: font.regular, fontSize: 14, lineHeight: 20 },
  label: { fontFamily: font.medium, fontSize: 14, lineHeight: 20, letterSpacing: 0.1 },
  column: { fontFamily: font.mono, fontSize: 12, lineHeight: 16, letterSpacing: 1 },
  data: { fontFamily: font.mono, fontSize: 14, lineHeight: 20 },
  dataStrong: { fontFamily: font.monoBold, fontSize: 16, lineHeight: 24 },
} as const
export type TypeName = keyof typeof type

export const MIN_TARGET = 48
