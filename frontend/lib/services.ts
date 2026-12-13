import { Connection } from '@solana/web3.js'
import { CoinGecko } from '@failsafe/core'
import { PROXY_URL, RPC_URL } from './config'

/** HTTP-only connection: confirmations poll (the proxy carries no websockets). */
export const connection = new Connection(RPC_URL, { commitment: 'confirmed', disableRetryOnRateLimit: true })
export const cg = new CoinGecko(PROXY_URL)

export async function proxyPost<T = any>(path: string, body: unknown): Promise<{ status: number; body: T }> {
  const res = await fetch(`${PROXY_URL}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { status: res.status, body: (await res.json().catch(() => ({}))) as T }
}

export async function proxyHealthy(): Promise<boolean> {
  try {
    const r = await fetch(`${PROXY_URL}/health`)
    return r.ok
  } catch {
    return false
  }
}

export type CloudRelayStatus = { configured: boolean; relay: string | null; lastRoundAt: string | null; guardsWatched: number }

/** The always-on cloud relay's last round (null when the proxy has none or is unreachable). */
export async function cloudRelayStatus(): Promise<CloudRelayStatus | null> {
  try {
    const r = await fetch(`${PROXY_URL}/relay/status`)
    return r.ok ? ((await r.json()) as CloudRelayStatus) : null
  } catch {
    return null
  }
}
