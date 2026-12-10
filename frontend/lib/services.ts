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
