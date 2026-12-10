import { Overpass_400Regular, Overpass_600SemiBold, Overpass_700Bold, Overpass_800ExtraBold } from '@expo-google-fonts/overpass'
import { OverpassMono_400Regular, OverpassMono_700Bold } from '@expo-google-fonts/overpass-mono'
import { useFonts } from 'expo-font'
import { Stack } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import * as SystemUI from 'expo-system-ui'
import { useEffect } from 'react'
import { AppProviders } from '@/components/app-providers'
import { color } from '@/components/ui/theme'
import { setupNotifications } from '@/lib/notify'
import { useSettings } from '@/lib/settings'

void SplashScreen.preventAutoHideAsync()
void SystemUI.setBackgroundColorAsync(color.ground)

function Root() {
  const { ready } = useSettings()
  const [fonts] = useFonts({
    Overpass_400Regular,
    Overpass_600SemiBold,
    Overpass_700Bold,
    Overpass_800ExtraBold,
    OverpassMono_400Regular,
    OverpassMono_700Bold,
  })
  useEffect(() => {
    if (fonts && ready) void SplashScreen.hideAsync()
  }, [fonts, ready])
  useEffect(() => {
    void setupNotifications(false)
  }, [])
  if (!fonts || !ready) return null
  return (
    <>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.ground }, animation: 'slide_from_right' }}>
        <Stack.Screen name="index" options={{ animation: 'none' }} />
        <Stack.Screen name="onboarding" options={{ animation: 'fade' }} />
        <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
        <Stack.Screen name="currency" options={{ presentation: 'modal' }} />
      </Stack>
      <StatusBar style="dark" />
    </>
  )
}

export default function RootLayout() {
  return (
    <AppProviders>
      <Root />
    </AppProviders>
  )
}
