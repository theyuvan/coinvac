/**
 * Relay mode on this phone: the shared relay engine in a foreground service.
 * Events feed the UI and local notifications.
 */
import { useSyncExternalStore } from 'react'
import { LAMPORTS_PER_SOL, Transaction } from '@solana/web3.js'
import { confirmByPolling, fetchRelay, registerRelayIx, updateRelayIx, type RelayEngine, type RelayEvent } from '@failsafe/core'
import { startAndroidRelay, stopAndroidRelay } from '@/modules/failsafe-sms'
import { GRACE_MS, PROGRAM, PROXY_URL } from './config'
import { connection } from './services'
import { getRelayKey } from './keys'
import { asyncKV, prefs } from './storage'
import { getTestFunds } from './funds'
import { notifyNow } from './notify'

export interface RelayState {
  on: boolean
  starting: boolean
  registered: boolean | null
  guardsWatched: number
  rescues: number
  lastError: string | null
  log: { at: number; text: string }[]
  /** Pending rescues this relay armed: guard -> { reason, rescueAt }. */
  armed: Record<string, { reason: string; rescueAt: number }>
}

let engine: RelayEngine | null = null
let state: RelayState = {
  on: false,
  starting: false,
  registered: null,
  guardsWatched: 0,
  rescues: 0,
  lastError: null,
  log: [],
  armed: {},
}
const listeners = new Set<() => void>()
const set = (patch: Partial<RelayState>) => {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}
const log = (text: string) => set({ log: [{ at: Date.now(), text }, ...state.log].slice(0, 50) })

export const localRelay = () => engine

export function useRelayState(): RelayState {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
  )
}

function onEvent(e: RelayEvent) {
  switch (e.type) {
    case 'guards':
      set({ guardsWatched: e.count })
      break
    case 'armed': {
      set({ armed: { ...state.armed, [e.guard]: { reason: e.reason, rescueAt: e.rescueAt } } })
      log(`Danger on ${e.guard.slice(0, 4)}: ${e.reason}`)
      const mins = Math.max(1, Math.round((e.rescueAt - Date.now()) / 60_000))
      void notifyNow(
        'Danger detected',
        `${e.reason}. Funds move to the safe wallet in ${mins} min unless you stop it.`,
        { guard: e.guard },
      )
      break
    }
    case 'stopped': {
      const { [e.guard]: _, ...rest } = state.armed
      set({ armed: rest })
      log(`Rescue stopped for ${e.guard.slice(0, 4)}`)
      break
    }
    case 'rescued': {
      const { [e.guard]: _, ...rest } = state.armed
      set({ armed: rest, rescues: state.rescues + 1 })
      log(`Rescued ${e.guard.slice(0, 4)}`)
      void notifyNow('Funds moved to safety', 'The guarded tokens are in your safe wallet.', {
        guard: e.guard,
        signature: e.signature,
      })
      break
    }
    case 'cancelled':
      log(`Guard ${e.guard.slice(0, 4)} turned off`)
      break
    case 'error':
      set({ lastError: e.message })
      break
  }
}

/** Funds the relay key from the faucet if needed and registers it onchain (relay key signs, not the wallet). */
async function ensureRegistered(): Promise<void> {
  const key = await getRelayKey()
  if (await fetchRelay(connection, key.publicKey, PROGRAM)) return void set({ registered: true })
  if ((await connection.getBalance(key.publicKey)) < 0.01 * LAMPORTS_PER_SOL) {
    const f = await getTestFunds(key.publicKey)
    if (!f.ok) throw new Error(`Relay needs a little devnet SOL for fees. ${f.message}`)
    for (let i = 0; i < 20 && (await connection.getBalance(key.publicKey)) < 0.01 * LAMPORTS_PER_SOL; i++)
      await new Promise((r) => setTimeout(r, 1500))
  }
  const smsNumber = (await prefs.get('relaySmsNumber')) ?? ''
  const tx = new Transaction().add(registerRelayIx(key.publicKey, smsNumber, undefined, PROGRAM))
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash()
  tx.recentBlockhash = blockhash
  tx.feePayer = key.publicKey
  tx.sign(key)
  const sig = await connection.sendRawTransaction(tx.serialize())
  await confirmByPolling(connection, sig, lastValidBlockHeight)
  set({ registered: true })
  log('This phone is now a registered relay')
}

/** Strips spaces and dashes; empty, or + then 7 to 15 digits. */
export function normalizeSmsNumber(raw: string): string | null {
  const n = raw.replace(/[\s()-]/g, '')
  if (!n) return ''
  return /^\+?\d{7,15}$/.test(n) ? n : null
}

/** The SMS number this phone's relay has published onchain, or null when not registered. */
export async function publishedSmsNumber(): Promise<string | null> {
  const r = await fetchRelay(connection, (await getRelayKey()).publicKey, PROGRAM)
  return r ? r.smsNumber : null
}

/**
 * Saves this phone's SMS number and, if the relay is registered, publishes it onchain
 * (signed by the relay key). Before registration it is published when Relay mode turns on.
 */
export async function saveSmsNumber(raw: string): Promise<{ number: string; published: boolean }> {
  const number = normalizeSmsNumber(raw)
  if (number === null) throw new Error('Enter the number with country code, like +91 98765 43210.')
  await prefs.set('relaySmsNumber', number)
  const key = await getRelayKey()
  const relay = await fetchRelay(connection, key.publicKey, PROGRAM)
  if (!relay) return { number, published: false }
  if (relay.smsNumber === number) return { number, published: true }
  const tx = new Transaction().add(updateRelayIx(key.publicKey, number, PROGRAM))
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash()
  tx.recentBlockhash = blockhash
  tx.feePayer = key.publicKey
  tx.sign(key)
  const sig = await connection.sendRawTransaction(tx.serialize())
  await confirmByPolling(connection, sig, lastValidBlockHeight)
  log(number ? `Published SMS number ${number}` : 'Removed the SMS number')
  return { number, published: true }
}

export async function startRelay(opts: { graceMs?: number } = {}): Promise<void> {
  if (engine || state.starting) return
  set({ starting: true, lastError: null })
  let step = 'Loading the relay key'
  try {
    const relayKeypair = await getRelayKey()
    step = 'Registering this relay'
    await ensureRegistered()
    step = 'Starting the relay'
    engine = await startAndroidRelay({
      connection,
      proxyBase: PROXY_URL,
      relayKeypair,
      store: asyncKV('fs:relay'),
      graceMs: opts.graceMs ?? GRACE_MS,
      pollMs: 15_000,
      onEvent,
    })
    await prefs.set('relayOn', '1')
    set({ on: true })
    log('Relay mode on')
  } catch (e) {
    console.warn(`[relay] ${step} failed`, (e as Error)?.stack ?? e)
    set({ lastError: `${step} failed: ${(e as Error)?.message ?? String(e)}` })
    throw e
  } finally {
    set({ starting: false })
  }
}

export async function stopRelay(): Promise<void> {
  stopAndroidRelay()
  engine = null
  await prefs.set('relayOn', '0')
  set({ on: false, guardsWatched: 0, armed: {} })
  log('Relay mode off')
}

/** Rebuilds the engine when an SMS wakes a dead process (headless task). */
export async function engineForHeadless(): Promise<RelayEngine | null> {
  if (engine) return engine
  if ((await prefs.get('relayOn')) !== '1') return null
  await startRelay().catch(() => {})
  return engine
}
