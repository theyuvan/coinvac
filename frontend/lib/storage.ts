import AsyncStorage from '@react-native-async-storage/async-storage'
import type { KV } from '@failsafe/core'

/** Namespaced AsyncStorage KV; the relay engine keeps pending rescues and phone numbers here. */
export function asyncKV(ns: string): KV {
  const p = (k: string) => `${ns}:${k}`
  return {
    get: (k) => AsyncStorage.getItem(p(k)),
    set: (k, v) => AsyncStorage.setItem(p(k), v),
    del: (k) => AsyncStorage.removeItem(p(k)),
  }
}

export const prefs = asyncKV('fs:prefs')
