/**
 * Device keys, kept in the Android Keystore-backed secure store.
 *  - phone key: Ed25519, can only cancel guards (SMS kill switch). Never moves funds.
 *  - relay key: signs rescues and relay SMS when Relay mode is on.
 */
import * as SecureStore from 'expo-secure-store'
import { Keypair } from '@solana/web3.js'
import { newPhoneKey, phoneKeyFromSecret, type PhoneKey } from '@failsafe/core'

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
const unhex = (s: string) => Uint8Array.from(s.match(/../g)!.map((h) => parseInt(h, 16)))

let phone: PhoneKey | null = null
let relay: Keypair | null = null

export async function getPhoneKey(): Promise<PhoneKey> {
  if (phone) return phone
  const stored = await SecureStore.getItemAsync('fs.phoneKey')
  if (stored) phone = phoneKeyFromSecret(unhex(stored))
  else {
    phone = newPhoneKey()
    await SecureStore.setItemAsync('fs.phoneKey', hex(phone.secret))
  }
  return phone
}

export async function getRelayKey(): Promise<Keypair> {
  if (relay) return relay
  const stored = await SecureStore.getItemAsync('fs.relayKey')
  if (stored) relay = Keypair.fromSecretKey(unhex(stored))
  else {
    relay = Keypair.generate()
    await SecureStore.setItemAsync('fs.relayKey', hex(relay.secretKey))
  }
  return relay
}
