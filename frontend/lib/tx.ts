/**
 * Wallet-signed actions through Mobile Wallet Adapter (Seeker Connect / any MWA wallet,
 * incl. the Fake Wallet judges use). Confirmation polls, since the proxy is HTTP-only.
 */
import { PublicKey, TransactionInstruction, TransactionMessage, VersionedTransaction } from '@solana/web3.js'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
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
import { PROGRAM } from './config'
import { connection } from './services'
import { getPhoneKey } from './keys'

export function useWalletActions() {
  const { account, signAndSendTransactions } = useMobileWallet()
  const qc = useQueryClient()

  async function send(ixs: TransactionInstruction[]): Promise<string> {
    if (!account) throw new Error('Connect a wallet first')
    const {
      context: { slot: minContextSlot },
      value: { blockhash, lastValidBlockHeight },
    } = await connection.getLatestBlockhashAndContext()
    const message = new TransactionMessage({
      payerKey: account.publicKey,
      recentBlockhash: blockhash,
      instructions: ixs,
    }).compileToV0Message()
    const signature = await signAndSendTransactions(new VersionedTransaction(message), minContextSlot)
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
  if (/cancel|declin|reject/i.test(raw)) return 'You declined in the wallet. Nothing was sent.'
  if (/Network request failed|fetch failed|ECONN/i.test(raw))
    return 'No connection to Failsafe. Check your internet and try again.'
  if (/insufficient|0x1\b|lamports/i.test(raw)) return 'Not enough devnet SOL for the fee. Use Get test funds.'
  if (/expired/i.test(raw)) return 'The network took too long. Try again.'
  const named = explainError(e)
  return named.length < 80 ? named : 'Something went wrong. Try again.'
}
