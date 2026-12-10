import * as Notifications from 'expo-notifications'
import { Platform } from 'react-native'
import Constants from 'expo-constants'
import type { PublicKey } from '@solana/web3.js'
import { signPushRegister } from '@failsafe/core'
import { getPhoneKey } from './keys'
import { proxyPost } from './services'

export const ALERT_CHANNEL = 'failsafe-alerts'

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
})

/** Creates the alert channel; asks for permission only when `ask` (in context, not at launch). */
export async function setupNotifications(ask = true): Promise<boolean> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(ALERT_CHANNEL, {
      name: 'Guard alerts',
      description: 'Danger detected, rescue countdowns and results',
      importance: Notifications.AndroidImportance.MAX,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    })
  }
  if (!ask) return (await Notifications.getPermissionsAsync()).status === 'granted'
  const { status } = await Notifications.requestPermissionsAsync()
  return status === 'granted'
}

export function notifyNow(title: string, body: string, data: Record<string, string> = {}) {
  return Notifications.scheduleNotificationAsync({
    content: { title, body, data },
    trigger: Platform.OS === 'android' ? { channelId: ALERT_CHANNEL } : null,
  })
}

/**
 * Remote push needs an Expo project id + FCM credentials. Without them this quietly
 * returns false and alerts arrive by SMS or from Relay mode on this phone.
 */
export async function registerRemotePush(guard: PublicKey): Promise<boolean> {
  try {
    const projectId = Constants.expoConfig?.extra?.eas?.projectId
    if (!projectId) return false
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data
    const r = await proxyPost('/push/register', signPushRegister(guard, token, (await getPhoneKey()).secret))
    return r.status === 200
  } catch {
    return false
  }
}
