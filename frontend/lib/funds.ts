import { PublicKey } from '@solana/web3.js'
import { proxyPost } from './services'

export interface FaucetResult {
  ok: boolean
  message: string
  signature?: string
}

/** "Get test funds": 0.05 devnet SOL + 10 demo USDC from the proxy's prefunded wallet. */
export async function getTestFunds(wallet: PublicKey): Promise<FaucetResult> {
  try {
    const r = await proxyPost<{ ok?: boolean; signature?: string; error?: string }>('/faucet', {
      wallet: wallet.toBase58(),
    })
    if (r.status === 200)
      return { ok: true, message: '0.05 SOL and 10 demo USDC are on the way.', signature: r.body.signature }
    if (r.status === 429) return { ok: true, message: 'This wallet already has test funds.' }
    if (r.status === 503) return { ok: false, message: 'The test faucet is not set up on this server yet.' }
    return { ok: false, message: r.body.error ?? `Faucet error ${r.status}` }
  } catch {
    return { ok: false, message: 'No connection to Failsafe. Check your internet.' }
  }
}
