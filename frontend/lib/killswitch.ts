/**
 * Stopping is always one step away (PRODUCT principle 2).
 *  - Kill switch: phone-key-signed cancel; by internet (proxy submits) or by SMS to relays (offline).
 *  - STOP: signed stop of a pending rescue, to every relay (in-process relay included).
 *  - Register: tell relays which number gets SMS alerts for a guard.
 */
import { PublicKey } from '@solana/web3.js'
import { encodePhoneCommand, type GuardAccount } from '@failsafe/core'
import { FailsafeSms, requestSmsPermissions } from '@/modules/failsafe-sms'
import { getPhoneKey } from './keys'
import { cachedRelayNumbers } from './queries'
import { proxyPost } from './services'
import { localRelay } from './relay'

export type Channel = 'internet' | 'sms' | 'this-phone'

export interface SendResult {
  ok: boolean
  channel: Channel
  detail: string
  signature?: string
}

/** The exact SMS the phone sends; signed offline, works in airplane mode with SMS on. */
export async function killSwitchSms(g: Pick<GuardAccount, 'address' | 'nonce'>): Promise<string> {
  return encodePhoneCommand('C', g.address, g.nonce, await getPhoneKey())
}

export function smsAvailable(): boolean {
  return !!FailsafeSms && FailsafeSms.hasTelephony()
}

async function smsToRelays(body: string): Promise<SendResult> {
  if (!smsAvailable()) return { ok: false, channel: 'sms', detail: 'This phone cannot send SMS.' }
  if (!FailsafeSms!.hasPermissions() && !(await requestSmsPermissions()))
    return { ok: false, channel: 'sms', detail: 'SMS permission is off. Turn it on in Settings to use offline mode.' }
  const numbers = await cachedRelayNumbers()
  if (!numbers.length) return { ok: false, channel: 'sms', detail: 'No relay with an SMS number is known yet.' }
  const sent = await Promise.allSettled(numbers.map((n) => FailsafeSms!.sendSms(n, body)))
  const ok = sent.filter((s) => s.status === 'fulfilled').length
  return ok
    ? { ok: true, channel: 'sms', detail: `Sent to ${ok} relay${ok > 1 ? 's' : ''}. A reply confirms when it is done.` }
    : { ok: false, channel: 'sms', detail: 'The SMS did not go out. Check signal.' }
}

/** Tries the fastest path first: this phone's relay, then internet, then SMS. */
export async function killSwitch(g: GuardAccount, prefer?: Channel): Promise<SendResult> {
  const sms = await killSwitchSms(g)
  const relay = localRelay()
  if ((!prefer || prefer === 'this-phone') && relay) {
    const reply = await relay.handleSms('this-phone', sms)
    if (reply && /OFF/.test(reply)) return { ok: true, channel: 'this-phone', detail: 'Guard is off.' }
  }
  if (!prefer || prefer === 'internet') {
    try {
      const r = await proxyPost<{ ok?: boolean; signature?: string; error?: string; alreadyInactive?: boolean }>(
        '/cancel',
        { sms },
      )
      if (r.status === 200 && r.body.ok)
        return {
          ok: true,
          channel: 'internet',
          detail: r.body.alreadyInactive ? 'Guard was already off.' : 'Guard is off.',
          signature: r.body.signature,
        }
      if (prefer === 'internet') return { ok: false, channel: 'internet', detail: r.body.error ?? `Error ${r.status}` }
    } catch {
      if (prefer === 'internet') return { ok: false, channel: 'internet', detail: 'No internet.' }
    }
  }
  return smsToRelays(sms)
}

/**
 * STOP a pending rescue on every relay. The guard stays on.
 * This phone's relay first, then the internet (the proxy records it for every relay),
 * then SMS to relays, so it works with any one of them.
 */
export async function stopRescue(g: Pick<GuardAccount, 'address' | 'nonce'>): Promise<SendResult> {
  const body = encodePhoneCommand('S', g.address, g.nonce, await getPhoneKey())
  const relay = localRelay()
  if (relay) await relay.handleSms('this-phone', body)
  let online = false
  try {
    const r = await proxyPost<{ ok?: boolean; status?: string }>('/stop', { sms: body })
    if (r.status === 200 && r.body.ok) online = true
    else if (r.status === 200 && r.body.status)
      return { ok: false, channel: 'internet', detail: `Too late: the guard is already ${r.body.status.toLowerCase()}.` }
  } catch {}
  const sms = smsAvailable() ? await smsToRelays(body) : null
  if (online) return { ok: true, channel: 'internet', detail: 'Rescue stopped on every relay. The guard stays on.' }
  if (relay) return { ok: true, channel: 'this-phone', detail: 'Rescue stopped on this phone. No internet, so other relays get it by SMS.' }
  return sms ?? { ok: false, channel: 'sms', detail: 'STOP needs internet, SMS or Relay mode on this phone.' }
}

/** After creating a guard: relays learn which number gets SMS alerts (only if SMS is allowed). */
export async function registerForSmsAlerts(guard: PublicKey, nonce: bigint): Promise<void> {
  if (!smsAvailable() || !FailsafeSms!.hasPermissions()) return
  const body = encodePhoneCommand('R', guard, nonce, await getPhoneKey())
  await smsToRelays(body).catch(() => {})
}
