/** Material 3 controls in the Mountain rescue world. Every target is at least 48 dp. */
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'
import * as Haptics from 'expo-haptics'
import type { ComponentProps, ReactNode } from 'react'
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type TextInputProps,
  type ViewStyle,
} from 'react-native'
import { T } from './text'
import { color, MIN_TARGET, radius, space, type as ts } from './theme'

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name']
export function Icon({ name, size = 24, c = color.text }: { name: IconName; size?: number; c?: string }) {
  return <MaterialCommunityIcons name={name} size={size} color={c} />
}

export const tap = () => Haptics.selectionAsync().catch(() => {})
export const thud = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {})

type Kind = 'filled' | 'armed' | 'safe' | 'tonal' | 'outlined' | 'text'
const kinds: Record<Kind, { bg: string; fg: string; border?: string; ripple: string }> = {
  filled: { bg: color.rescue, fg: color.onRescue, ripple: '#00000026' },
  armed: { bg: color.rescue, fg: color.onRescue, ripple: '#00000026' },
  safe: { bg: color.safe, fg: color.onSafe, ripple: '#00000026' },
  tonal: { bg: color.surfaceHigh, fg: color.text, ripple: '#FFFFFF1A' },
  outlined: { bg: 'transparent', fg: color.text, border: color.line, ripple: '#FFFFFF1A' },
  text: { bg: 'transparent', fg: color.rescue, ripple: '#FF6A2B22' },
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
  big,
}: {
  label: string
  onPress: () => void
  kind?: Kind
  icon?: IconName
  busy?: boolean
  disabled?: boolean
  style?: ViewStyle
  hint?: string
  big?: boolean
}) {
  const k = kinds[kind]
  const off = disabled || busy
  return (
    <Pressable
      onPress={() => {
        if (kind === 'filled' || kind === 'armed' || kind === 'safe') thud()
        onPress()
      }}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      android_ripple={{ color: k.ripple }}
      style={[
        styles.button,
        big && { minHeight: 56 },
        { backgroundColor: k.bg, borderColor: k.border ?? 'transparent', opacity: disabled ? 0.4 : 1 },
        kind === 'text' && { paddingHorizontal: space(1.5) },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={k.fg} /> : icon ? <Icon name={icon} size={20} c={k.fg} /> : null}
      <T v="button" c={k.fg}>
        {label}
      </T>
    </Pressable>
  )
}

export function IconButton({
  icon,
  label,
  onPress,
  c = color.text,
}: {
  icon: IconName
  label: string
  onPress: () => void
  c?: string
}) {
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

/** Round wallet action: icon disc above a short label. */
export function ActionButton({
  icon,
  label,
  onPress,
  primary,
}: {
  icon: IconName
  label: string
  onPress: () => void
  primary?: boolean
}) {
  return (
    <Pressable
      onPress={() => {
        tap()
        onPress()
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={styles.action}
    >
      {({ pressed }) => (
        <>
          <View
            style={[
              styles.actionDisc,
              primary ? styles.actionPrimary : null,
              pressed && { transform: [{ scale: 0.94 }] },
            ]}
          >
            <Icon name={icon} size={24} c={primary ? color.onRescue : color.text} />
          </View>
          <T v="smallStrong" c={color.text} style={{ fontSize: 13 }}>
            {label}
          </T>
        </>
      )}
    </Pressable>
  )
}

/** Filter/choice chip (Material 3). */
export function Chip({
  label,
  selected,
  onPress,
  mono,
}: {
  label: string
  selected: boolean
  onPress: () => void
  mono?: boolean
}) {
  return (
    <Pressable
      onPress={() => {
        tap()
        onPress()
      }}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      android_ripple={{ color: '#FFFFFF1F' }}
      style={[styles.chip, selected ? styles.chipOn : null]}
    >
      {selected ? <Icon name="check" size={18} c={color.onRescue} /> : null}
      <T v={mono ? 'data' : 'smallStrong'} c={selected ? color.onRescue : color.text}>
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

/** Segmented range switch (1H / 1D / 7D / 30D). */
export function Segmented<V extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly V[]
  value: V
  onChange: (v: V) => void
}) {
  return (
    <View style={styles.seg} accessibilityRole="radiogroup">
      {options.map((o) => {
        const on = o === value
        return (
          <Pressable
            key={o}
            onPress={() => {
              tap()
              onChange(o)
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={o}
            style={[styles.segItem, on && styles.segOn]}
          >
            <T v="smallStrong" c={on ? color.text : color.muted}>
              {o}
            </T>
          </Pressable>
        )
      })}
    </View>
  )
}

export function Field({
  label,
  help,
  error,
  left,
  right,
  ...rest
}: TextInputProps & { label: string; help?: string; error?: string | null; left?: ReactNode; right?: ReactNode }) {
  return (
    <View style={{ gap: space(0.75) }}>
      <T v="label" c={color.muted}>
        {label}
      </T>
      <View style={[styles.field, error ? { borderColor: color.error } : null]}>
        {left}
        <TextInput
          placeholderTextColor={color.faint}
          selectionColor={color.rescue}
          cursorColor={color.rescue}
          accessibilityLabel={label}
          autoCapitalize="none"
          autoCorrect={false}
          {...rest}
          style={[ts.data, { color: color.text, flex: 1, minHeight: 52, paddingVertical: space(1) }]}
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

/** A titled group of content on the ground. */
export function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <View style={{ gap: space(1.5) }}>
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

/** Key / value line. */
export function DataRow({
  k,
  v,
  c = color.text,
  last,
  icon,
}: {
  k: string
  v: string
  c?: string
  last?: boolean
  icon?: IconName
}) {
  return (
    <View style={[styles.dataRow, last ? null : styles.hair]}>
      {icon ? <Icon name={icon} size={20} c={color.faint} /> : null}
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

/** Pressable list item (Material 3 one/two-line) with an icon disc. */
export function ListItem({
  icon,
  title,
  sub,
  trailing,
  onPress,
  last,
  tint,
}: {
  icon?: IconName
  title: string
  sub?: string
  trailing?: ReactNode
  onPress?: () => void
  last?: boolean
  tint?: string
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      android_ripple={{ color: '#FFFFFF14' }}
      style={[styles.listItem, last ? null : styles.hair]}
    >
      {icon ? (
        <View style={[styles.iconDisc, tint ? { backgroundColor: tint + '22' } : null]}>
          <Icon name={icon} size={20} c={tint ?? color.muted} />
        </View>
      ) : null}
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

/** Status pill: a dot and a word, tinted by state. */
export function StatusPill({ label, c, solid }: { label: string; c: string; solid?: boolean }) {
  return (
    <View style={[styles.pill, { backgroundColor: solid ? c : c + '1F', borderColor: c + '55' }]}>
      {solid ? null : <View style={[styles.pillDot, { backgroundColor: c }]} />}
      <T v="label" c={solid ? color.onRescue : c} style={{ fontSize: 12 }}>
        {label}
      </T>
    </View>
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
  action: { alignItems: 'center', gap: space(1), minWidth: 72, minHeight: MIN_TARGET },
  actionDisc: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: color.surfaceHigh,
    borderWidth: 1,
    borderColor: color.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionPrimary: {
    backgroundColor: color.rescue,
    borderColor: color.rescue,
    shadowColor: color.rescue,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.5,
    shadowRadius: 12,
    elevation: 8,
  },
  chip: {
    minHeight: 40,
    marginVertical: 4,
    paddingHorizontal: space(2),
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(0.75),
    overflow: 'hidden',
  },
  chipOn: { backgroundColor: color.rescue, borderColor: color.rescue },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space(1) },
  seg: {
    flexDirection: 'row',
    backgroundColor: color.surface,
    borderRadius: radius.pill,
    padding: 4,
    borderWidth: 1,
    borderColor: color.line,
  },
  segItem: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  segOn: { backgroundColor: color.surfaceTop },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: radius.md,
    paddingHorizontal: space(2),
    backgroundColor: color.surface,
  },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 32 },
  dataRow: { flexDirection: 'row', alignItems: 'center', gap: space(1.5), minHeight: 48, paddingVertical: space(1) },
  hair: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  card: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    paddingHorizontal: space(2),
    paddingVertical: space(1),
  },
  listItem: { flexDirection: 'row', alignItems: 'center', gap: space(2), minHeight: 64, paddingVertical: space(1) },
  iconDisc: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: color.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 26,
    paddingHorizontal: space(1.25),
    borderRadius: radius.pill,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  pillDot: { width: 7, height: 7, borderRadius: 4 },
})

/** Material 3 switch: outlined track and small thumb when off, filled track and large thumb when on. */
export function M3Switch({
  value,
  onChange,
  disabled,
  label,
}: {
  value: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
  label: string
}) {
  return (
    <Pressable
      onPress={() => {
        tap()
        onChange(!value)
      }}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled: !!disabled }}
      hitSlop={8}
      style={{ minHeight: MIN_TARGET, justifyContent: 'center', opacity: disabled ? 0.5 : 1 }}
    >
      <View
        style={{
          width: 52,
          height: 32,
          borderRadius: 16,
          borderWidth: 2,
          borderColor: value ? color.rescue : color.faint,
          backgroundColor: value ? color.rescue : color.surfaceHigh,
          justifyContent: 'center',
          paddingHorizontal: value ? 2 : 6,
          alignItems: value ? 'flex-end' : 'flex-start',
        }}
      >
        <View
          style={{
            width: value ? 24 : 16,
            height: value ? 24 : 16,
            borderRadius: 12,
            backgroundColor: value ? color.onRescue : color.faint,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {value ? <Icon name="check" size={16} c={color.rescue} /> : null}
        </View>
      </View>
    </Pressable>
  )
}
