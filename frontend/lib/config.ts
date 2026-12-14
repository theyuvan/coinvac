import { PublicKey } from '@solana/web3.js'
import { PROGRAM_ID } from '@failsafe/core'

/**
 * Everything the app talks to goes through the Coinvac proxy: CoinGecko, devnet RPC,
 * faucet, push and the internet kill switch. No API key exists in the app.
 * Emulator default reaches the host's `npm run proxy:dev` at 10.0.2.2.
 */
export const PROXY_URL = (process.env.EXPO_PUBLIC_PROXY_URL || 'http://10.0.2.2:8787').replace(/\/+$/, '')
export const RPC_URL = `${PROXY_URL}/rpc`
export const PROGRAM = new PublicKey(process.env.EXPO_PUBLIC_PROGRAM_ID || PROGRAM_ID.toBase58())
export const CLUSTER = 'devnet' as const
export const CHAIN = 'solana:devnet' as const

/** Grace period relays wait for STOP before rescuing (relay default). */
export const GRACE_MS = 5 * 60_000
/** Watched token suggested for judges' test guards: liquid and moves every minute. */
export const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'

export const explorerTx = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=${CLUSTER}`
export const explorerAddress = (a: string) => `https://explorer.solana.com/address/${a}?cluster=${CLUSTER}`

/** How Coinvac identifies itself to the wallet (Phantom refuses an identity without a uri). */
export const APP_IDENTITY = { name: 'Coinvac', uri: 'https://github.com/theyuvan/coingecko', icon: 'favicon.ico' }
