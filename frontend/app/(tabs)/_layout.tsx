import type { BottomTabBarProps } from 'expo-router/build/layouts/Tabs'
import { Tabs } from 'expo-router'
import { Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Icon, type IconName } from '@/components/ui/controls'
import { T } from '@/components/ui/text'
import { color, space } from '@/components/ui/theme'
import { useRelays } from '@/lib/queries'

const TABS: Record<string, { label: string; icon: IconName; active: IconName }> = {
  index: { label: 'Board', icon: 'shield-outline', active: 'shield-half-full' },
  ask: { label: 'Ask', icon: 'chart-areaspline-variant', active: 'chart-areaspline' },
  relay: { label: 'Relay', icon: 'access-point', active: 'access-point-network' },
  profile: { label: 'Profile', icon: 'account-circle-outline', active: 'account-circle' },
}

/** Material 3 navigation bar: 80 dp, pill indicator on the active destination. */
function NavBar({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets()
  return (
    <View style={[styles.bar, { paddingBottom: insets.bottom }]} accessibilityRole="tablist">
      {state.routes.map((route, i) => {
        const t = TABS[route.name]
        if (!t) return null
        const focused = state.index === i
        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={t.label}
            onPress={() => {
              if (!focused) navigateToTab(route.key)
            }}
            style={styles.item}
          >
            <View style={[styles.indicator, { backgroundColor: focused ? color.rescue + '29' : 'transparent' }]}>
              <Icon name={focused ? t.active : t.icon} c={focused ? color.rescue : color.muted} />
            </View>
            <T v="smallStrong" c={focused ? color.text : color.muted} style={{ fontSize: 12, lineHeight: 16 }}>
              {t.label}
            </T>
          </Pressable>
        )
      })}
    </View>
  )
}

export default function TabsLayout() {
  // Keeps the relay SMS numbers cached while online, for SMS commands with no internet.
  useRelays()
  return (
    <Tabs
      tabBar={(p) => <NavBar {...p} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: color.ground } }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="ask" />
      <Tabs.Screen name="relay" />
      <Tabs.Screen name="profile" />
    </Tabs>
  )
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    backgroundColor: color.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line,
  },
  item: { flex: 1, height: 80, alignItems: 'center', justifyContent: 'center', gap: space(0.5) },
  indicator: {
    width: 64,
    height: 32,
    borderRadius: 16,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
})
