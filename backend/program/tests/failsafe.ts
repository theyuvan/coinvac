import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import {
  Ed25519Program,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SystemProgram,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  createMint,
  getAccount,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import { ed25519 } from "@noble/curves/ed25519";
import { assert } from "chai";
import { Failsafe } from "../target/types/failsafe";

const CANCEL_TAG = Buffer.from("FSCANCEL");

describe("failsafe", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.Failsafe as Program<Failsafe>;
  const conn = provider.connection;
  const payer = (provider.wallet as anchor.Wallet).payer;

  const owner = Keypair.generate();
  const safe = Keypair.generate();
  const thief = Keypair.generate();
  const relayKey = Keypair.generate();
  const strangerKey = Keypair.generate(); // never registers
  const phoneSecret = ed25519.utils.randomPrivateKey();
  const phonePub = new PublicKey(ed25519.getPublicKey(phoneSecret));
  const watchMint = new PublicKey("DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263");

  const [config] = PublicKey.findProgramAddressSync([Buffer.from("config")], program.programId);
  const relayPda = (k: PublicKey) =>
    PublicKey.findProgramAddressSync([Buffer.from("relay"), k.toBuffer()], program.programId)[0];
  const guardPda = (ta: PublicKey) =>
    PublicKey.findProgramAddressSync([Buffer.from("guard"), ta.toBuffer()], program.programId)[0];

  let mint: PublicKey;
  let ownerAta: PublicKey;
  let safeAta: PublicKey;
  let thiefAta: PublicKey;

  async function fund(k: PublicKey) {
    const sig = await conn.requestAirdrop(k, 2 * LAMPORTS_PER_SOL);
    await conn.confirmTransaction(sig, "confirmed");
  }

  async function expectError(p: Promise<unknown>, code: string) {
    try {
      await p;
      assert.fail(`expected ${code}`);
    } catch (e: any) {
      const s = String(e?.error?.errorCode?.code ?? e?.message ?? e) + String(e?.logs ?? "");
      assert.include(s, code, s);
    }
  }

  function cancelMessage(guard: PublicKey, nonce: anchor.BN): Buffer {
    return Buffer.concat([CANCEL_TAG, guard.toBuffer(), nonce.toArrayLike(Buffer, "le", 8)]);
  }

  async function createGuard(threshold = 50) {
    await program.methods
      .createGuard({
        safeWallet: safe.publicKey,
        phoneKey: phonePub,
        watchMint,
        triggerKind: 3,
        thresholdBps: threshold,
        windowSecs: 600,
        amount: new anchor.BN(5_000_000),
      })
      .accountsPartial({
        config,
        guard: guardPda(ownerAta),
        tokenAccount: ownerAta,
        mint,
        owner: owner.publicKey,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([owner])
      .rpc();
  }

  async function closeGuard() {
    await program.methods
      .closeGuard()
      .accountsPartial({
        guard: guardPda(ownerAta),
        tokenAccount: ownerAta,
        owner: owner.publicKey,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([owner])
      .rpc();
  }

  function rescue(signer: Keypair, dest: PublicKey) {
    return program.methods
      .rescue(1)
      .accountsPartial({
        guard: guardPda(ownerAta),
        relay: relayPda(signer.publicKey),
        relayAuthority: signer.publicKey,
        tokenAccount: ownerAta,
        mint,
        safeTokenAccount: dest,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([signer])
      .rpc();
  }

  before(async () => {
    await Promise.all([owner, relayKey, strangerKey].map((k) => fund(k.publicKey)));
    mint = await createMint(conn, payer, payer.publicKey, null, 6);
    ownerAta = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, owner.publicKey)).address;
    safeAta = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, safe.publicKey)).address;
    thiefAta = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, thief.publicKey)).address;
    await mintTo(conn, payer, mint, ownerAta, payer, 10_000_000);
  });

  it("initializes an open registry", async () => {
    await program.methods.initialize(true).accountsPartial({ config, admin: payer.publicKey }).rpc();
    const cfg = await program.account.config.fetch(config);
    assert.isTrue(cfg.openRegistry);
  });

  it("registers a relay", async () => {
    await program.methods
      .registerRelay("+15550100")
      .accountsPartial({
        config,
        relay: relayPda(relayKey.publicKey),
        authority: relayKey.publicKey,
        admin: null,
      })
      .signers([relayKey])
      .rpc();
    const r = await program.account.relay.fetch(relayPda(relayKey.publicKey));
    assert.ok(r.authority.equals(relayKey.publicKey));
    assert.equal(r.smsNumber, "+15550100");
  });

  it("lets a relay change its SMS number", async () => {
    await program.methods
      .updateRelay("+15550199")
      .accountsPartial({ relay: relayPda(relayKey.publicKey), authority: relayKey.publicKey })
      .signers([relayKey])
      .rpc();
    const r = await program.account.relay.fetch(relayPda(relayKey.publicKey));
    assert.equal(r.smsNumber, "+15550199");
  });

  it("refuses an SMS number change from another key", async () => {
    await expectError(
      program.methods
        .updateRelay("+15550000")
        .accountsPartial({ relay: relayPda(relayKey.publicKey), authority: strangerKey.publicKey })
        .signers([strangerKey])
        .rpc(),
      "ConstraintSeeds"
    );
  });

  it("creates a guard and approves the guard PDA as delegate", async () => {
    await createGuard();
    const g = await program.account.guard.fetch(guardPda(ownerAta));
    assert.equal(g.status, 0);
    assert.ok(g.safeWallet.equals(safe.publicKey));
    const ta = await getAccount(conn, ownerAta);
    assert.ok(ta.delegate?.equals(guardPda(ownerAta)));
    assert.equal(Number(ta.delegatedAmount), 5_000_000);
  });

  it("refuses a rescue to any wallet but the safe wallet", async () => {
    await expectError(rescue(relayKey, thiefAta), "NotSafeWallet");
  });

  it("refuses a rescue from an unregistered key", async () => {
    await expectError(rescue(strangerKey, safeAta), "AccountNotInitialized");
  });

  it("rescues to the safe wallet", async () => {
    await rescue(relayKey, safeAta);
    const safeBal = await getAccount(conn, safeAta);
    assert.equal(Number(safeBal.amount), 5_000_000);
    const g = await program.account.guard.fetch(guardPda(ownerAta));
    assert.equal(g.status, 2);
    const r = await program.account.relay.fetch(relayPda(relayKey.publicKey));
    assert.equal(r.rescueCount, 1);
  });

  it("refuses a second rescue", async () => {
    await expectError(rescue(relayKey, safeAta), "GuardNotActive");
  });

  it("closes the rescued guard", async () => {
    await closeGuard();
    assert.isNull(await conn.getAccountInfo(guardPda(ownerAta)));
  });

  it("rejects a phone cancel signed by the wrong key", async () => {
    await createGuard();
    const guard = guardPda(ownerAta);
    const g = await program.account.guard.fetch(guard);
    const wrong = ed25519.utils.randomPrivateKey();
    const msg = cancelMessage(guard, g.nonce);
    const edIx = Ed25519Program.createInstructionWithPublicKey({
      publicKey: ed25519.getPublicKey(wrong),
      message: msg,
      signature: ed25519.sign(msg, wrong),
    });
    await expectError(
      program.methods
        .cancelGuardByPhone()
        .accountsPartial({
          guard,
          relay: relayPda(relayKey.publicKey),
          submitter: relayKey.publicKey,
          instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
        })
        .preInstructions([edIx])
        .signers([relayKey])
        .rpc(),
      "WrongPhoneKey"
    );
  });

  it("rejects a phone cancel with no Ed25519 instruction", async () => {
    await expectError(
      program.methods
        .cancelGuardByPhone()
        .accountsPartial({
          guard: guardPda(ownerAta),
          relay: null,
          submitter: relayKey.publicKey,
          instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
        })
        .signers([relayKey])
        .rpc(),
      "MissingEd25519Ix"
    );
  });

  it("cancels by phone signature, then refuses rescue", async () => {
    const guard = guardPda(ownerAta);
    const g = await program.account.guard.fetch(guard);
    const msg = cancelMessage(guard, g.nonce);
    const edIx = Ed25519Program.createInstructionWithPublicKey({
      publicKey: phonePub.toBytes(),
      message: msg,
      signature: ed25519.sign(msg, phoneSecret),
    });
    await program.methods
      .cancelGuardByPhone()
      .accountsPartial({
        guard,
        relay: relayPda(relayKey.publicKey),
        submitter: relayKey.publicKey,
        instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
      })
      .preInstructions([edIx])
      .signers([relayKey])
      .rpc();
    assert.equal((await program.account.guard.fetch(guard)).status, 1);
    await expectError(rescue(relayKey, safeAta), "GuardNotActive");
  });

  it("closes the guard and revokes the delegate", async () => {
    await closeGuard();
    const ta = await getAccount(conn, ownerAta);
    assert.isNull(ta.delegate);
  });

  it("an old cancel cannot replay against a new guard at the same address", async () => {
    // Previous guard's message used the old nonce (slot); a new guard gets a new one.
    await createGuard();
    const guard = guardPda(ownerAta);
    const stale = cancelMessage(guard, new anchor.BN(1));
    const edIx = Ed25519Program.createInstructionWithPublicKey({
      publicKey: phonePub.toBytes(),
      message: stale,
      signature: ed25519.sign(stale, phoneSecret),
    });
    await expectError(
      program.methods
        .cancelGuardByPhone()
        .accountsPartial({ guard, relay: null, submitter: relayKey.publicKey, instructions: SYSVAR_INSTRUCTIONS_PUBKEY })
        .preInstructions([edIx])
        .signers([relayKey])
        .rpc(),
      "WrongCancelMessage"
    );
  });

  it("only the owner can cancel with a wallet", async () => {
    const guard = guardPda(ownerAta);
    await expectError(
      program.methods.cancelGuard().accountsPartial({ guard, owner: thief.publicKey }).signers([thief]).rpc(),
      "NotOwner"
    );
    await program.methods.cancelGuard().accountsPartial({ guard, owner: owner.publicKey }).signers([owner]).rpc();
    assert.equal((await program.account.guard.fetch(guard)).status, 1);
  });
});
