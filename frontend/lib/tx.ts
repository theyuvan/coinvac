/**
 * Wallet-signed actions through Mobile Wallet Adapter (Seeker Connect / any MWA wallet,
 * incl. the Fake Wallet judges use). Confirmation polls, since the proxy is HTTP-only.
 */
import { PublicKey, TransactionInstruction, TransactionMessage, VersionedTransaction } from '@solana/web3.js'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { Buffer } from 'buffer'
import { useQueryClient } from '@tanstack/react-query'
import {
  cancelGuardIx,
  closeGuardIx,
  confirmByPolling,
  createGuardIx,
  explainError,
  guardPda,
  type CreateGuardParams,
  type GuardAccount,
} from '@failsafe/core'
import { APP_IDENTITY, CHAIN, PROGRAM } from './config'
import { connection } from './services'
import { getPhoneKey } from './keys'

export function useWalletActions() {
  const { account, connectAnd } = useMobileWallet()
  const qc = useQueryClient()

  async function send(ixs: TransactionInstruction[]): Promise<string> {
    if (!account) throw new Error('Connect a wallet first')
    const owner = account.publicKey
    let signed: VersionedTransaction | undefined
    let minContextSlot = 0
    let lastValidBlockHeight = 0
    let expectedHash = ''
    // One wallet session: connect first, then fetch the blockhash right before the confirm
    // screen. Fetching it earlier let it expire while the user approved the connect screen.
    await connectAnd(async (wallet) => {
      const w = wallet as unknown as {
        authorize(p: object): Promise<{ accounts: { address: string }[] }>
        signTransactions(p: { transactions: VersionedTransaction[] }): Promise<VersionedTransaction[]>
      }
      const auth = await w.authorize({ chain: CHAIN, identity: APP_IDENTITY })
      const picked = auth.accounts.map((a) => new PublicKey(Buffer.from(a.address, 'base64')))
      if (!picked.some((k) => k.equals(owner)))
        throw new Error(`Switch the wallet to the account ${owner.toBase58().slice(0, 6)}… that owns this guard, then try again.`)
      // A finalized blockhash is known to every devnet node, including the one the wallet asks.
      const { context, value } = await connection.getLatestBlockhashAndContext('finalized')
      minContextSlot = context.slot
      lastValidBlockHeight = value.lastValidBlockHeight
      expectedHash = value.blockhash
      const message = new TransactionMessage({ payerKey: owner, recentBlockhash: value.blockhash, instructions: ixs }).compileToV0Message()
      ;[signed] = await w.signTransactions({ transactions: [new VersionedTransaction(message)] })
    })
    if (!signed) throw new Error('The wallet returned no signature.')
    const sentHash = signed.message.recentBlockhash
    if (sentHash !== expectedHash) {
      console.warn('[wallet] blockhash replaced by wallet', expectedHash, '->', sentHash)
      throw new Error(
        'The wallet signed this for a different network. In Phantom: Settings → Developer Settings → Testnet Mode on, Solana Devnet, then reopen Coinvac.'
      )
    }
    // The wallet only signs; Coinvac sends to devnet itself, so a wallet left on mainnet still works.
    const signature = await connection.sendRawTransaction(signed.serialize(), {
      minContextSlot,
      maxRetries: 5,
      preflightCommitment: 'confirmed',
    })
    await confirmByPolling(connection, signature, lastValidBlockHeight)
    await qc.invalidateQueries()
    return signature
  }

  return {
    owner: account?.publicKey ?? null,

    async createGuard(p: Omit<CreateGuardParams, 'owner' | 'phoneKey'>) {
      if (!account) throw new Error('Connect a wallet first')
      const phone = await getPhoneKey()
      const sig = await send([createGuardIx({ ...p, owner: account.publicKey, phoneKey: phone.publicKey }, PROGRAM)])
      return { signature: sig, guard: guardPda(p.tokenAccount, PROGRAM) }
    },

    cancelGuard: (guard: PublicKey) => send([cancelGuardIx(guard, account!.publicKey, PROGRAM)]),

    closeGuard: (g: GuardAccount) => send([closeGuardIx(g.address, g.tokenAccount, account!.publicKey, PROGRAM)]),
  }
}

/** Plain-language message for any failure the user can see. */
export function humanError(e: unknown): string {
  const raw = String((e as Error)?.message ?? e)
  console.warn('[wallet] action failed:', raw, (e as { code?: unknown })?.code ?? '')
  // Only a real "user tapped Cancel/Close" maps to this; other wallet refusals keep their reason.
  if (/user (declined|rejected|cancel)|not signed|ERROR_NOT_SIGNED|cancelled by user/i.test(raw))
    return 'You declined in the wallet. Nothing was sent.'
  if (/authoriz/i.test(raw)) return `The wallet refused to connect: ${raw.slice(0, 120)}. Reconnect in Profile and try again.`
  if (/different network/i.test(raw)) return raw
  if (/simulat|declin|reject/i.test(raw)) return `The wallet refused this transaction: ${raw.slice(0, 140)}`
  if (/Network request failed|fetch failed|ECONN/i.test(raw))
    return 'No connection to Coinvac. Check your internet and try again.'
  if (/insufficient|0x1\b|lamports/i.test(raw)) return 'Not enough devnet SOL for the fee. Use Get test funds.'
  if (/expired/i.test(raw)) return 'The network took too long. Try again.'
  const named = explainError(e)
  return named.length < 80 ? named : 'Something went wrong. Try again.'
}
