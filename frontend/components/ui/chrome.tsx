/** App chrome: yellow top app bar, screen scaffold, notices, snackbar, attribution. */
import { router } from 'expo-router'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, View, type ScrollViewProps } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ATTRIBUTION } from '@failsafe/core'
import { Button, Icon, IconButton, type IconName } from './controls'
import { T } from './text'
import { color, MIN_TARGET, radius, risk, space, type Risk } from './theme'

export function TopBar({ title, back, right }: { title: string; back?: boolean; right?: ReactNode }) {
  const insets = useSafeAreaInsets()
  return (
    <View style={[styles.bar, { paddingTop: insets.top }]}>
      <View style={styles.barRow}>
        {back ? (
          <IconButton icon="arrow-left" label="Back" c={color.onShell} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        ) : (
          <View style={{ width: space(1) }} />
        )}
        <T v="title" c={color.onShell} style={{ flex: 1, fontSize: 20 }} accessibilityRole="header" numberOfLines={1}>
          {title}
        </T>
        {right}
      </View>
    </View>
  )
}

/** Small pill in the top bar (Devnet, relay state). */
export function BarPill({ label, dot }: { label: string; dot?: string }) {
  return (
    <View style={styles.pill}>
      {dot ? <View style={[styles.dot, { backgroundColor: dot }]} /> : null}
      <T v="column" c={color.onShell} style={{ letterSpacing: 0.5 }}>
        {label}
      </T>
    </View>
  )
}

export function Screen({ children, bottom = space(3), ...rest }: ScrollViewProps & { bottom?: number }) {
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: color.ground }}
      contentContainerStyle={{ padding: space(2), gap: space(3), paddingBottom: bottom }}
      keyboardShouldPersistTaps="handled"
      {...rest}
    >
      {children}
    </ScrollView>
  )
}

/** Full-width notice. Ramp colour on icon + border, never a one-sided bar. */
export function Notice({
  level = 'caution',
  icon,
  title,
  body,
  action,
}: {
  level?: Risk | 'info'
  icon?: IconName
  title: string
  body?: string
  action?: { label: string; onPress: () => void; busy?: boolean }
}) {
  const fg = level === 'info' ? color.muted : risk[level].fg
  return (
    <View style={[styles.notice, { borderColor: level === 'info' ? color.line : fg + '66' }]} accessibilityRole="summary">
      <Icon name={icon ?? (level === 'danger' ? 'alert-octagon-outline' : level === 'ok' ? 'check-circle-outline' : 'information-outline')} c={fg} />
      <View style={{ flex: 1, gap: space(0.5) }}>
        <T v="bodyStrong">{title}</T>
        {body ? (
          <T v="small" c={color.muted}>
            {body}
          </T>
        ) : null}
        {action ? <Button kind="text" label={action.label} onPress={action.onPress} busy={action.busy} style={{ alignSelf: 'flex-start', marginLeft: -space(1.5) }} /> : null}
      </View>
    </View>
  )
}

/** Data source line. Every CoinGecko figure in the app sits above one of these. */
export function Attribution({ at }: { at?: number }) {
  const time = at ? new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : null
  return (
    <View style={styles.attr}>
      <Icon name="database-outline" size={16} c={color.faint} />
      <T v="column" c={color.faint} style={{ letterSpacing: 0.5 }}>
        {ATTRIBUTION.toUpperCase()}
        {time ? ` · ${time}` : ''}
      </T>
    </View>
  )
}

// ---------------------------------------------------------------- snackbar

interface Snack {
  text: string
  action?: { label: string; onPress: () => void }
}
const SnackCtx = createContext<(s: Snack | string) => void>(() => {})
export const useSnack = () => useContext(SnackCtx)

export function SnackbarProvider({ children }: { children: ReactNode }) {
  const [snack, setSnack] = useState<Snack | null>(null)
  const t = useRef<ReturnType<typeof setTimeout> | null>(null)
  const insets = useSafeAreaInsets()
  const show = useCallback((s: Snack | string) => {
    if (t.current) clearTimeout(t.current)
    const next = typeof s === 'string' ? { text: s } : s
    setSnack(next)
    t.current = setTimeout(() => setSnack(null), next.action ? 8000 : 4000)
  }, [])
  useEffect(() => () => void (t.current && clearTimeout(t.current)), [])
  return (
    <SnackCtx.Provider value={show}>
      {children}
      {snack ? (
        <View style={[styles.snackWrap, { bottom: insets.bottom + 96 }]} pointerEvents="box-none">
          <View style={styles.snack} accessibilityLiveRegion="polite" accessibilityRole="alert">
            <T v="small" c={color.ground} style={{ flex: 1 }}>
              {snack.text}
            </T>
            {snack.action ? (
              <Pressable
                onPress={() => {
                  snack.action!.onPress()
                  setSnack(null)
                }}
                accessibilityRole="button"
                style={{ minHeight: MIN_TARGET, justifyContent: 'center', paddingHorizontal: space(1) }}
              >
                <T v="label" c="#7A5B00">
                  {snack.action.label}
                </T>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}
    </SnackCtx.Provider>
  )
}

const styles = StyleSheet.create({
  bar: { backgroundColor: color.shell },
  barRow: { height: 64, flexDirection: 'row', alignItems: 'center', gap: space(0.5), paddingRight: space(1) },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 28,
    paddingHorizontal: space(1.5),
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: '#0B1A2B40',
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  notice: {
    flexDirection: 'row',
    gap: space(1.5),
    padding: space(2),
    borderRadius: radius.card,
    borderWidth: 1,
    backgroundColor: color.row,
  },
  attr: { flexDirection: 'row', alignItems: 'center', gap: space(1), minHeight: 24 },
  snackWrap: { position: 'absolute', left: space(2), right: space(2) },
  snack: {
    minHeight: MIN_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(1),
    paddingLeft: space(2),
    paddingRight: space(1),
    paddingVertical: space(1),
    borderRadius: 4,
    backgroundColor: color.text,
    elevation: 6,
  },
})
