import { Barlow_400Regular, Barlow_500Medium, Barlow_600SemiBold, Barlow_700Bold } from '@expo-google-fonts/barlow'
import { BarlowCondensed_600SemiBold, BarlowCondensed_700Bold } from '@expo-google-fonts/barlow-condensed'
import { useFonts } from 'expo-font'
import { Stack } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import * as SystemUI from 'expo-system-ui'
import { useEffect } from 'react'
import { AppProviders } from '@/components/app-providers'
import { color } from '@/components/ui/theme'
import { setupNotifications } from '@/lib/notify'
import { engineForHeadless } from '@/lib/relay'
import { useSettings } from '@/lib/settings'

void SplashScreen.preventAutoHideAsync()
void SystemUI.setBackgroundColorAsync(color.ground)

function Root() {
  const { ready } = useSettings()
  const [fonts] = useFonts({
    Barlow_400Regular,
    Barlow_500Medium,
    Barlow_600SemiBold,
    Barlow_700Bold,
    BarlowCondensed_600SemiBold,
    BarlowCondensed_700Bold,
  })
  useEffect(() => {
    if (fonts && ready) void SplashScreen.hideAsync()
  }, [fonts, ready])
  useEffect(() => {
    void setupNotifications(false)
    // Turn the relay back on if it was on before the app closed.
    void engineForHeadless()
  }, [])
  if (!fonts || !ready) return null
  return (
    <>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: color.ground },
          animation: 'slide_from_right',
        }}
      >
        <Stack.Screen name="index" options={{ animation: 'none' }} />
        <Stack.Screen name="onboarding" options={{ animation: 'fade' }} />
        <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
        <Stack.Screen name="currency" options={{ presentation: 'modal' }} />
        <Stack.Screen name="country" options={{ presentation: 'modal' }} />
      </Stack>
      <StatusBar style="light" />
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
