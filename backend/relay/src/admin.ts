/**
 * Operator CLI (devnet).
 *
 *   npm run admin -- init                 initialize the relay registry (open)
 *   npm run admin -- faucet-setup         faucet wallet + demo USDC mint -> proxy/.dev.vars
 *   npm run admin -- demo-guard [mint]    a test user with demo USDC creates a PriceMove 0.5%/10min guard
 *   npm run admin -- cancel-sms           print the SMS kill switch for the demo guard
 *   npm run admin -- status               list relays and guards
 *
 * Keys live in ./keys (gitignored). Funding uses devnet airdrops; if rate-limited,
 * fund the printed address at https://faucet.solana.com.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import bs58 from "bs58";
import { LAMPORTS_PER_SOL, PublicKey, Transaction, type Keypair, type TransactionInstruction } from "@solana/web3.js";
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import {
  GuardStatus,
  TriggerKind,
  confirmByPolling,
  configPda,
  createGuardIx,
  decodeConfig,
  encodePhoneCommand,
  fetchGuard,
  fetchGuards,
  fetchRelays,
  guardPda,
  initializeIx,
  phoneKeyFromSecret,
} from "@failsafe/core";
import { Connection } from "@solana/web3.js";
import { KEYS, PROGRAM, ROOT, keypair } from "./env";

// spl-token helpers confirm over websockets, which the HTTP-only proxy cannot carry.
const conn = new Connection(process.env.RPC_URL || "https://api.devnet.solana.com", "confirmed");
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

async function send(payer: Keypair, ixs: TransactionInstruction[], extra: Keypair[] = []) {
  const tx = new Transaction().add(...ixs);
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash();
  tx.recentBlockhash = blockhash;
  tx.feePayer = payer.publicKey;
  tx.sign(payer, ...extra);
  const sig = await conn.sendRawTransaction(tx.serialize());
  await confirmByPolling(conn, sig, lastValidBlockHeight);
  return sig;
}

async function ensureSol(k: Keypair, min = 0.2) {
  const bal = await conn.getBalance(k.publicKey);
  if (bal >= min * LAMPORTS_PER_SOL) return;
  try {
    const sig = await conn.requestAirdrop(k.publicKey, 1 * LAMPORTS_PER_SOL);
    await conn.confirmTransaction(sig, "confirmed");
  } catch (e) {
    throw new Error(`fund ${k.publicKey.toBase58()} with devnet SOL (https://faucet.solana.com): ${(e as Error).message}`);
  }
}

function setDevVar(name: string, value: string) {
  const p = resolve(ROOT, "backend", "proxy", ".dev.vars");
  const lines = existsSync(p) ? readFileSync(p, "utf8").split(/\r?\n/) : [];
  const i = lines.findIndex((l) => l.startsWith(`${name}=`));
  if (i >= 0) lines[i] = `${name}=${value}`;
  else lines.push(`${name}=${value}`);
  writeFileSync(p, lines.join("\n"));
}

const cmds: Record<string, (args: string[]) => Promise<void>> = {
  async init() {
    const admin = keypair("admin");
    await ensureSol(admin);
    const sig = await send(admin, [initializeIx(admin.publicKey, true, PROGRAM)]);
    console.log("registry initialized", sig);
  },

  async "faucet-setup"() {
    const faucet = keypair("faucet");
    await ensureSol(faucet, 0.5);
    const mint = await createMint(conn, faucet, faucet.publicKey, null, 6);
    setDevVar("FAUCET_SECRET_KEY", bs58.encode(faucet.secretKey));
    setDevVar("DEMO_MINT", mint.toBase58());
    console.log(`faucet ${faucet.publicKey.toBase58()}\ndemo USDC mint ${mint.toBase58()}`);
    console.log("written to backend/proxy/.dev.vars; for production: npx wrangler secret put FAUCET_SECRET_KEY / DEMO_MINT");
    writeFileSync(resolve(KEYS, "demo-mint.txt"), mint.toBase58());
  },

  async "demo-guard"(args) {
    const mintStr = args[0] ?? readFileSync(resolve(KEYS, "demo-mint.txt"), "utf8").trim();
    const mint = new PublicKey(mintStr);
    const faucet = keypair("faucet", false);
    const user = keypair("demo-user");
    const safe = keypair("demo-safe");
    const phone = keypair("demo-phone"); // ed25519 seed = first 32 bytes
    await ensureSol(user, 0.05);
    const ata = await getOrCreateAssociatedTokenAccount(conn, faucet, mint, user.publicKey);
    await mintTo(conn, faucet, mint, ata.address, faucet, 10_000_000n);
    const guard = guardPda(ata.address, PROGRAM);
    const sig = await send(user, [
      createGuardIx(
        {
          owner: user.publicKey,
          tokenAccount: ata.address,
          mint,
          safeWallet: safe.publicKey,
          phoneKey: phone.publicKey,
          watchMint: new PublicKey(args[1] ?? BONK),
          triggerKind: TriggerKind.PriceMove,
          thresholdBps: 50,
          windowSecs: 600,
          amount: 10_000_000n,
        },
        PROGRAM
      ),
    ]);
    writeFileSync(resolve(KEYS, "demo-guard.txt"), guard.toBase58());
    console.log(`guard ${guard.toBase58()} created (${sig})\nsafe wallet ${safe.publicKey.toBase58()}`);
  },

  async "cancel-sms"(args) {
    const guard = new PublicKey(args[0] ?? readFileSync(resolve(KEYS, "demo-guard.txt"), "utf8").trim());
    const g = await fetchGuard(conn, guard);
    if (!g) throw new Error("guard not found");
    const phone = phoneKeyFromSecret(keypair("demo-phone", false).secretKey.subarray(0, 32));
    console.log(encodePhoneCommand("C", guard, g.nonce, phone));
  },

  async status() {
    const cfgInfo = await conn.getAccountInfo(configPda(PROGRAM));
    if (!cfgInfo) {
      console.log("registry not initialized (run: npm run admin -- init)");
      return;
    }
    const cfg = decodeConfig(cfgInfo.data);
    console.log(`registry admin ${cfg.admin.toBase58()} open=${cfg.openRegistry} relays=${cfg.relayCount} guards=${cfg.guardCount}`);
    for (const r of await fetchRelays(conn, PROGRAM))
      console.log(`relay ${r.authority.toBase58()} sms="${r.smsNumber}" rescues=${r.rescueCount} cancels=${r.cancelCount}`);
    for (const g of await fetchGuards(conn, { programId: PROGRAM }))
      console.log(
        `guard ${g.address.toBase58()} ${GuardStatus[g.status]} kind=${TriggerKind[g.triggerKind]} ${g.thresholdBps}bps/${g.windowSecs}s watch=${g.watchMint.toBase58()}`
      );
  },
};

const [cmd, ...args] = process.argv.slice(2);
if (!cmd || !cmds[cmd]) {
  console.log(`commands: ${Object.keys(cmds).join(", ")}`);
  process.exit(1);
}
await cmds[cmd](args);
