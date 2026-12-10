/** Material 3 controls in the Departure Board world. Every target is at least 48 dp. */
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'
import type { ComponentProps, ReactNode } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native'
import { T } from './text'
import { color, font, MIN_TARGET, radius, space, type as ts } from './theme'

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name']
export function Icon({ name, size = 24, c = color.text }: { name: IconName; size?: number; c?: string }) {
  return <MaterialCommunityIcons name={name} size={size} color={c} />
}

type Kind = 'filled' | 'armed' | 'tonal' | 'outlined' | 'text'
const kinds: Record<Kind, { bg: string; fg: string; border?: string }> = {
  filled: { bg: color.shell, fg: color.onShell },
  armed: { bg: color.armed, fg: color.onArmed },
  tonal: { bg: color.rowHigh, fg: color.text },
  outlined: { bg: 'transparent', fg: color.text, border: color.line },
  text: { bg: 'transparent', fg: color.shell },
}

export function Button({
  label,
  onPress,
  kind = 'filled',
  icon,
  busy,
  disabled,
  style,
  hint,
}: {
  label: string
  onPress: () => void
  kind?: Kind
  icon?: IconName
  busy?: boolean
  disabled?: boolean
  style?: ViewStyle
  hint?: string
}) {
  const k = kinds[kind]
  const off = disabled || busy
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      android_ripple={{ color: kind === 'filled' || kind === 'armed' ? '#00000022' : '#FFFFFF1F' }}
      style={[
        styles.button,
        { backgroundColor: k.bg, borderColor: k.border ?? 'transparent', opacity: disabled ? 0.45 : 1 },
        kind === 'text' && { paddingHorizontal: space(1.5) },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={k.fg} /> : icon ? <Icon name={icon} size={20} c={k.fg} /> : null}
      <T v="label" c={k.fg} style={{ fontFamily: font.bold }}>
        {label}
      </T>
    </Pressable>
  )
}

export function IconButton({ icon, label, onPress, c = color.text }: { icon: IconName; label: string; onPress: () => void; c?: string }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      android_ripple={{ color: '#FFFFFF22', borderless: true, radius: 24 }}
      style={styles.iconButton}
    >
      <Icon name={icon} c={c} />
    </Pressable>
  )
}

/** Filter/choice chip (Material 3). */
export function Chip({ label, selected, onPress, mono }: { label: string; selected: boolean; onPress: () => void; mono?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      android_ripple={{ color: '#FFFFFF1F' }}
      style={[styles.chip, selected ? { backgroundColor: color.shell, borderColor: color.shell } : null]}
    >
      {selected ? <Icon name="check" size={18} c={color.onShell} /> : null}
      <T v={mono ? 'data' : 'label'} c={selected ? color.onShell : color.text}>
        {label}
      </T>
    </Pressable>
  )
}

export function ChipRow({ children }: { children: ReactNode }) {
  return (
    <View style={styles.chipRow} accessibilityRole="radiogroup">
      {children}
    </View>
  )
}

export function Field({ label, help, error, right, ...rest }: TextInputProps & { label: string; help?: string; error?: string | null; right?: ReactNode }) {
  return (
    <View style={{ gap: space(0.5) }}>
      <T v="label" c={color.muted}>
        {label}
      </T>
      <View style={[styles.field, error ? { borderColor: color.error } : null]}>
        <TextInput
          placeholderTextColor={color.faint}
          selectionColor={color.shell}
          cursorColor={color.shell}
          accessibilityLabel={label}
          autoCapitalize="none"
          autoCorrect={false}
          {...rest}
          style={[ts.data, { color: color.text, flex: 1, minHeight: MIN_TARGET, paddingVertical: space(1) }]}
        />
        {right}
      </View>
      {error ? (
        <T v="small" c={color.error}>
          {error}
        </T>
      ) : help ? (
        <T v="small" c={color.muted}>
          {help}
        </T>
      ) : null}
    </View>
  )
}

/** A titled group of content on the board ground. */
export function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <View style={{ gap: space(1) }}>
      <View style={styles.sectionHead}>
        <T v="title" accessibilityRole="header">
          {title}
        </T>
        {aside}
      </View>
      {children}
    </View>
  )
}

/** Key / value line on the 8 dp grid, value in mono. */
export function DataRow({ k, v, c = color.text, last }: { k: string; v: string; c?: string; last?: boolean }) {
  return (
    <View style={[styles.dataRow, last ? null : styles.hair]}>
      <T v="small" c={color.muted} style={{ flex: 1 }}>
        {k}
      </T>
      <T v="data" c={c} style={{ flexShrink: 1, textAlign: 'right' }} selectable>
        {v}
      </T>
    </View>
  )
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>
}

/** Pressable list item (Material 3 one/two-line). */
export function ListItem({
  icon,
  title,
  sub,
  trailing,
  onPress,
  last,
}: {
  icon?: IconName
  title: string
  sub?: string
  trailing?: ReactNode
  onPress?: () => void
  last?: boolean
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      android_ripple={{ color: '#FFFFFF14' }}
      style={[styles.listItem, last ? null : styles.hair]}
    >
      {icon ? <Icon name={icon} c={color.muted} /> : null}
      <View style={{ flex: 1, gap: 2 }}>
        <T v="bodyStrong">{title}</T>
        {sub ? (
          <T v="small" c={color.muted}>
            {sub}
          </T>
        ) : null}
      </View>
      {trailing ?? (onPress ? <Icon name="chevron-right" c={color.faint} /> : null)}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  button: {
    minHeight: MIN_TARGET,
    paddingHorizontal: space(3),
    borderRadius: radius.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space(1),
    overflow: 'hidden',
  },
  iconButton: { width: MIN_TARGET, height: MIN_TARGET, alignItems: 'center', justifyContent: 'center' },
  chip: {
    minHeight: 40,
    marginVertical: 4,
    paddingHorizontal: space(2),
    borderRadius: 8,
    borderWidth: 1,
    borderColor: color.line,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(1),
    overflow: 'hidden',
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space(1) },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: radius.cell,
    paddingHorizontal: space(1.5),
    backgroundColor: color.row,
  },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 32 },
  dataRow: { flexDirection: 'row', alignItems: 'center', gap: space(2), minHeight: 40, paddingVertical: space(1) },
  hair: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  card: { backgroundColor: color.row, borderRadius: radius.card, paddingHorizontal: space(2), paddingVertical: space(1) },
  listItem: { flexDirection: 'row', alignItems: 'center', gap: space(2), minHeight: 64, paddingVertical: space(1) },
})
