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
import {
  ComputeBudgetProgram,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SYSVAR_CLOCK_PUBKEY,
  SYSVAR_RENT_PUBKEY,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";

const BPF_LOADER_UPGRADEABLE = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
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
    // The devnet airdrop is often closed: fall back to the admin wallet.
    const admin = keypair("admin", false);
    if (!admin || admin.publicKey.equals(k.publicKey) || (await conn.getBalance(admin.publicKey)) < (min + 0.1) * LAMPORTS_PER_SOL)
      throw new Error(`fund ${k.publicKey.toBase58()} with devnet SOL (https://faucet.solana.com): ${(e as Error).message}`);
    await send(admin, [SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: k.publicKey, lamports: Math.round(min * LAMPORTS_PER_SOL) })]);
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

  /**
   * Deploy a built program (.so) through the upgradeable loader with plain RPC calls.
   * Windows Solana CLIs cannot parse sBPFv3 ELFs, which devnet now requires (SIMD-0500);
   * the cluster still verifies the program when it is deployed. If the program already
   * exists it is upgraded in place (admin must be the upgrade authority).
   *   npm run admin -- deploy <failsafe.so> [program-keypair.json]
   */
  async deploy(args) {
    const elf = readFileSync(args[0]);
    const programKp = Keypair.fromSecretKey(
      Uint8Array.from(JSON.parse(readFileSync(args[1] ?? resolve(ROOT, "backend/program/target/deploy/failsafe-keypair.json"), "utf8")))
    );
    const admin = keypair("admin", false);
    const [programData] = PublicKey.findProgramAddressSync([programKp.publicKey.toBuffer()], BPF_LOADER_UPGRADEABLE);
    const upgrade = !!(await conn.getAccountInfo(programKp.publicKey));
    if (upgrade) {
      const pd = (await conn.getAccountInfo(programData))!;
      // ProgramData: u32 tag, u64 slot, u8 option + 32-byte authority, then the ELF.
      if (!pd.data[12] || !new PublicKey(pd.data.subarray(13, 45)).equals(admin.publicKey))
        throw new Error("admin is not the upgrade authority of this program");
      if (elf.length > pd.data.length - 45) throw new Error(`new program (${elf.length} bytes) exceeds the deployed max (${pd.data.length - 45})`);
      console.log(`upgrading ${programKp.publicKey.toBase58()}`);
    }
    const fee = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 10_000 });
    const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
    const u64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };

    // 1) Buffer account holding the ELF, authority = admin. DEPLOY_BUFFER resumes an earlier upload.
    const bufLen = 37 + elf.length; // UpgradeableLoaderState::Buffer metadata + bytes
    let bufferKey: PublicKey;
    if (process.env.DEPLOY_BUFFER) {
      bufferKey = new PublicKey(process.env.DEPLOY_BUFFER);
      const info = await conn.getAccountInfo(bufferKey);
      if (!info || info.data.length !== bufLen) throw new Error("DEPLOY_BUFFER does not match this file");
    } else {
      const buffer = Keypair.generate();
      bufferKey = buffer.publicKey;
      await send(admin, [
        fee,
        SystemProgram.createAccount({
          fromPubkey: admin.publicKey,
          newAccountPubkey: buffer.publicKey,
          lamports: await conn.getMinimumBalanceForRentExemption(bufLen),
          space: bufLen,
          programId: BPF_LOADER_UPGRADEABLE,
        }),
        new TransactionInstruction({
          programId: BPF_LOADER_UPGRADEABLE,
          keys: [
            { pubkey: buffer.publicKey, isSigner: false, isWritable: true },
            { pubkey: admin.publicKey, isSigner: false, isWritable: false },
          ],
          data: u32(0), // InitializeBuffer
        }),
      ], [buffer]);
    }
    console.log(`buffer ${bufferKey.toBase58()} (${elf.length} bytes)`);

    // 2) Write the ELF in chunks. Public devnet RPC rate-limits sends, so go one at a time,
    // back off on errors, then re-read the buffer and resend only what is still missing.
    const CHUNK = 900;
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const missing = async () => {
      const data = (await conn.getAccountInfo(bufferKey))!.data.subarray(37);
      const out: number[] = [];
      for (let off = 0; off < elf.length; off += CHUNK)
        if (!Buffer.from(data.subarray(off, off + CHUNK)).equals(elf.subarray(off, off + CHUNK))) out.push(off);
      return out;
    };
    let pending = await missing();
    for (let round = 0; pending.length && round < 10; round++) {
      let { blockhash } = await conn.getLatestBlockhash();
      for (let i = 0; i < pending.length; i++) {
        if (i % 100 === 99) blockhash = (await conn.getLatestBlockhash()).blockhash;
        const off = pending[i];
        const bytes = elf.subarray(off, off + CHUNK);
        const tx = new Transaction().add(fee, new TransactionInstruction({
          programId: BPF_LOADER_UPGRADEABLE,
          keys: [
            { pubkey: bufferKey, isSigner: false, isWritable: true },
            { pubkey: admin.publicKey, isSigner: true, isWritable: false },
          ],
          data: Buffer.concat([u32(1), u32(off), u64(bytes.length), bytes]), // Write
        }));
        tx.recentBlockhash = blockhash;
        tx.feePayer = admin.publicKey;
        tx.sign(admin);
        for (let attempt = 0; attempt < 5; attempt++) {
          try {
            await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 3 });
            break;
          } catch {
            await sleep(1000 * 2 ** attempt);
          }
        }
        await sleep(250);
      }
      await sleep(10_000);
      const before = pending.length;
      pending = await missing();
      console.log(`write round ${round + 1}: ${before - pending.length}/${before} landed, ${pending.length} left`);
    }
    if (pending.length) throw new Error(`${pending.length} chunks still missing; resume with DEPLOY_BUFFER=${bufferKey.toBase58()}`);
    console.log("buffer verified");

    if (upgrade) {
      const sig = await send(admin, [
        fee,
        ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
        new TransactionInstruction({
          programId: BPF_LOADER_UPGRADEABLE,
          keys: [
            { pubkey: programData, isSigner: false, isWritable: true },
            { pubkey: programKp.publicKey, isSigner: false, isWritable: true },
            { pubkey: bufferKey, isSigner: false, isWritable: true },
            { pubkey: admin.publicKey, isSigner: false, isWritable: true }, // spill: buffer rent back
            { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
            { pubkey: SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
            { pubkey: admin.publicKey, isSigner: true, isWritable: false },
          ],
          data: u32(3), // Upgrade
        }),
      ]);
      console.log(`program ${programKp.publicKey.toBase58()} upgraded (${sig})`);
      return;
    }

    // 3) Create the program account and deploy (room to grow 2x for later upgrades).
    const sig = await send(admin, [
      fee,
      ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
      SystemProgram.createAccount({
        fromPubkey: admin.publicKey,
        newAccountPubkey: programKp.publicKey,
        lamports: await conn.getMinimumBalanceForRentExemption(36),
        space: 36,
        programId: BPF_LOADER_UPGRADEABLE,
      }),
      new TransactionInstruction({
        programId: BPF_LOADER_UPGRADEABLE,
        keys: [
          { pubkey: admin.publicKey, isSigner: true, isWritable: true },
          { pubkey: programData, isSigner: false, isWritable: true },
          { pubkey: programKp.publicKey, isSigner: false, isWritable: true },
          { pubkey: bufferKey, isSigner: false, isWritable: true },
          { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
          { pubkey: SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
          { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
          { pubkey: admin.publicKey, isSigner: true, isWritable: false },
        ],
        data: Buffer.concat([u32(2), u64(elf.length * 2)]), // DeployWithMaxDataLen
      }),
    ], [programKp]);
    console.log(`program ${programKp.publicKey.toBase58()} deployed (${sig})`);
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
