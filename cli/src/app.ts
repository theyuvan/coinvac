/**
 * The "app" as a library: every action the phone app will perform, against the
 * real backend (proxy, CoinGecko, devnet program, relay engine). The interactive
 * menu and the scripted e2e run both call these.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import {
  CoinGecko,
  GuardStatus,
  MemoryKV,
  PROGRAM_ID,
  RelayEngine,
  TriggerKind,
  buildReport,
  cancelGuardIx,
  closeGuardIx,
  configPda,
  confirmByPolling,
  createGuardIx,
  decodeConfig,
  encodePhoneCommand,
  explorerTx,
  fetchGuard,
  fetchGuards,
  guardPda,
  phoneKeyFromSecret,
  registerRelayIx,
  relayPda,
  setupWarnings,
  verifyRelayText,
  type GuardAccount,
  type PhoneKey,
  type RelayEvent,
} from "@failsafe/core";
import { Metrics } from "./metrics";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const STATE = resolve(ROOT, "cli", ".state");

function loadEnv() {
  const p = resolve(ROOT, ".env");
  if (!existsSync(p)) return;
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined && m[2] !== "") process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
loadEnv();

function stateKey(name: string): Keypair {
  const p = resolve(STATE, `${name}.json`);
  if (existsSync(p)) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, "utf8"))));
  mkdirSync(STATE, { recursive: true });
  const k = Keypair.generate();
  writeFileSync(p, JSON.stringify(Array.from(k.secretKey)), { mode: 0o600 });
  return k;
}

export const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
/** Fake numbers for the simulated SMS network. */
export const MY_NUMBER = "+15550001111";

export type Log = (line: string) => void;

export class App {
  readonly metrics = new Metrics();
  readonly proxy = (process.env.PROXY_URL || "http://127.0.0.1:8787").replace(/\/+$/, "");
  readonly programId = new PublicKey(process.env.PROGRAM_ID || PROGRAM_ID.toBase58());
  /** Stand-in for the user's MWA wallet. */
  readonly wallet = stateKey("wallet");
  readonly safe = stateKey("safe-wallet");
  /** Device key that can only cancel guards. */
  readonly phone: PhoneKey = phoneKeyFromSecret(stateKey("phone").secretKey.subarray(0, 32));
  readonly relayKey = stateKey("relay");
  readonly conn: Connection;
  /** Public devnet, only for airdrops (the proxy refuses requestAirdrop). */
  readonly publicConn = new Connection("https://api.devnet.solana.com", "confirmed");
  readonly cg: CoinGecko;
  relay: RelayEngine | null = null;
  inbox: { to: string; text: string; verified: boolean; at: number }[] = [];
  log: Log = console.log;

  constructor() {
    const m = this.metrics;
    const cgFetch = m.wrapFetch((url) => {
      const path = new URL(url).pathname.replace(/^\/cg/, "");
      return `coingecko ${path
        .replace(/\/(tokens|pools|token_price)\/[^/]+/, "/$1/:id")
        .replace(/^\/onchain\/(simple\/)?networks\/solana/, "")}`;
      // 400 on liquidity_events = pool's DEX not covered: an expected answer, not an error.
    }, (url, status) => status === 400 && url.includes("/liquidity_events"));
    this.cg = new CoinGecko(this.proxy, cgFetch);
    const rpcFetch = m.wrapFetch((_url, init) => {
      try {
        const body = JSON.parse(String(init?.body ?? "{}"));
        return `rpc ${Array.isArray(body) ? "batch" : body.method}`;
      } catch {
        return "rpc ?";
      }
    });
    this.conn = new Connection(process.env.CLI_RPC_URL || `${this.proxy}/rpc`, {
      commitment: "confirmed",
      fetch: rpcFetch as any,
    });
  }

  // ------------------------------------------------------------------ status

  async health() {
    const out: Record<string, unknown> = {};
    out.proxy = await this.metrics
      .time("proxy /health", () => fetch(`${this.proxy}/health`).then((r) => r.ok))
      .catch(() => false);
    out.coingecko = await this.metrics
      .time("proxy /cg/ping", () => fetch(`${this.proxy}/cg/ping`).then((r) => r.ok))
      .catch(() => false);
    const prog = await this.conn.getAccountInfo(this.programId).catch(() => null);
    out.programDeployed = !!prog?.executable;
    const cfg = await this.conn.getAccountInfo(configPda(this.programId)).catch(() => null);
    out.registry = cfg ? decodeConfig(cfg.data) : null;
    out.walletSol = (await this.conn.getBalance(this.wallet.publicKey).catch(() => 0)) / LAMPORTS_PER_SOL;
    out.relaySol = (await this.conn.getBalance(this.relayKey.publicKey).catch(() => 0)) / LAMPORTS_PER_SOL;
    return out as {
      proxy: boolean;
      coingecko: boolean;
      programDeployed: boolean;
      registry: ReturnType<typeof decodeConfig> | null;
      walletSol: number;
      relaySol: number;
    };
  }

  async tokenBalances(owner = this.wallet.publicKey) {
    const res = await this.conn.getParsedTokenAccountsByOwner(owner, {
      programId: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"),
    });
    return res.value.map((a) => ({
      account: a.pubkey,
      mint: new PublicKey(a.account.data.parsed.info.mint),
      amount: BigInt(a.account.data.parsed.info.tokenAmount.amount),
      ui: Number(a.account.data.parsed.info.tokenAmount.uiAmount ?? 0),
      decimals: a.account.data.parsed.info.tokenAmount.decimals as number,
      delegate: a.account.data.parsed.info.delegate as string | undefined,
    }));
  }

  // ------------------------------------------------------------------ funds

  /** "Get test funds" button: proxy faucet (0.05 SOL + 10 demo USDC). */
  async getTestFunds() {
    const r = await this.metrics.time("proxy /faucet", async () => {
      const res = await fetch(`${this.proxy}/faucet`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: this.wallet.publicKey.toBase58() }),
      });
      return { status: res.status, body: (await res.json()) as any };
    });
    return r;
  }

  /** Extra SOL for local testing (public devnet airdrop, rate limited). */
  async airdrop(to: PublicKey, sol = 1) {
    return this.metrics.time("devnet airdrop", async () => {
      const sig = await this.publicConn.requestAirdrop(to, sol * LAMPORTS_PER_SOL);
      await this.publicConn.confirmTransaction(sig, "confirmed");
      return sig;
    });
  }

  async transferSol(to: PublicKey, sol: number) {
    return this.send("tx transfer SOL", [
      SystemProgram.transfer({ fromPubkey: this.wallet.publicKey, toPubkey: to, lamports: Math.round(sol * LAMPORTS_PER_SOL) }),
    ]);
  }

  // ------------------------------------------------------------------ CoinGecko

  async ask(query: string) {
    return this.metrics.time("flow ask report", () => buildReport(this.cg, query));
  }

  async inspect(query: string) {
    const address = await this.cg.resolve(query);
    if (!address) return null;
    const [token, info] = await Promise.all([this.cg.token(address), this.cg.tokenInfo(address).catch(() => null)]);
    return { address, token, info, warnings: setupWarnings(info, token.reserveUsd) };
  }

  // ------------------------------------------------------------------ guards (wallet-signed, like MWA)

  async send(name: string, ixs: TransactionInstruction[], signer: Keypair = this.wallet): Promise<string> {
    return this.metrics.time(name, async () => {
      const tx = new Transaction().add(...ixs);
      const { blockhash, lastValidBlockHeight } = await this.conn.getLatestBlockhash();
      tx.recentBlockhash = blockhash;
      tx.feePayer = signer.publicKey;
      tx.sign(signer);
      const sig = await this.conn.sendRawTransaction(tx.serialize());
      await confirmByPolling(this.conn, sig, lastValidBlockHeight, 800);
      return sig;
    });
  }

  async createGuard(p: {
    tokenAccount: PublicKey;
    mint: PublicKey;
    amount: bigint;
    watchMint: PublicKey;
    triggerKind: TriggerKind;
    thresholdBps: number;
    windowSecs: number;
    safeWallet?: PublicKey;
  }) {
    const sig = await this.send("tx create_guard", [
      createGuardIx(
        {
          owner: this.wallet.publicKey,
          tokenAccount: p.tokenAccount,
          mint: p.mint,
          safeWallet: p.safeWallet ?? this.safe.publicKey,
          phoneKey: this.phone.publicKey,
          watchMint: p.watchMint,
          triggerKind: p.triggerKind,
          thresholdBps: p.thresholdBps,
          windowSecs: p.windowSecs,
          amount: p.amount,
        },
        this.programId
      ),
    ]);
    const guard = guardPda(p.tokenAccount, this.programId);
    this.metrics.mark("guard created", guard.toBase58().slice(0, 8));
    return { guard, sig };
  }

  async myGuards(): Promise<GuardAccount[]> {
    return this.metrics.time("flow list guards", () =>
      fetchGuards(this.conn, { owner: this.wallet.publicKey, programId: this.programId })
    );
  }

  guard(address: PublicKey) {
    return fetchGuard(this.conn, address);
  }

  async cancelWithWallet(guard: PublicKey) {
    return this.send("tx cancel_guard (wallet)", [cancelGuardIx(guard, this.wallet.publicKey, this.programId)]);
  }

  async closeGuard(g: GuardAccount) {
    return this.send("tx close_guard", [closeGuardIx(g.address, g.tokenAccount, this.wallet.publicKey, this.programId)]);
  }

  // ------------------------------------------------------------------ SMS (simulated network)

  /** One-SMS kill switch, signed offline by the phone key. */
  killSwitchSms(g: GuardAccount): string {
    return encodePhoneCommand("C", g.address, g.nonce, this.phone);
  }

  /** "Text" a relay: the in-process relay handles it exactly like a received SMS. */
  async textRelay(body: string): Promise<{ reply: string | null; verified: boolean; text: string | null }> {
    if (!this.relay) throw new Error("Relay mode is off: turn it on first");
    this.metrics.inc("sms sent to relay");
    this.metrics.inc("sms segments sent", segments(body));
    const reply = await this.metrics.time(`relay sms ${smsKind(body)}`, () => this.relay!.handleSms(MY_NUMBER, body));
    if (!reply) return { reply: null, verified: false, text: null };
    const v = verifyRelayText(reply, [this.relayKey.publicKey]);
    this.metrics.inc("sms replies received");
    this.metrics.inc("sms segments received", segments(reply));
    return { reply, verified: v.verified, text: v.text };
  }

  /** Internet kill switch: same signed command, submitted by the proxy. */
  async cancelViaInternet(sms: string) {
    return this.metrics.time("proxy /cancel", async () => {
      const res = await fetch(`${this.proxy}/cancel`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sms }),
      });
      return { status: res.status, body: (await res.json()) as any };
    });
  }

  // ------------------------------------------------------------------ relay mode on this device

  async ensureRelayRegistered(log: Log = this.log) {
    const relayPdaInfo = await this.relayRegistered();
    if (relayPdaInfo) return;
    const bal = await this.conn.getBalance(this.relayKey.publicKey);
    if (bal < 0.01 * LAMPORTS_PER_SOL) {
      log(`  funding relay key ${short(this.relayKey.publicKey)} with 0.02 SOL from the wallet`);
      await this.transferSol(this.relayKey.publicKey, 0.02);
    }
    await this.send("tx register_relay", [registerRelayIx(this.relayKey.publicKey, "+15550009999", undefined, this.programId)], this.relayKey);
    log(`  relay ${short(this.relayKey.publicKey)} registered onchain`);
  }

  async relayRegistered() {
    return this.conn.getAccountInfo(relayPda(this.relayKey.publicKey, this.programId));
  }

  startRelay(opts: { graceMs: number; pollMs: number; onEvent?: (e: RelayEvent) => void }) {
    if (this.relay) return this.relay;
    const m = this.metrics;
    this.relay = new RelayEngine({
      connection: this.conn,
      coingecko: this.cg,
      relayKeypair: this.relayKey,
      programId: this.programId,
      store: new MemoryKV(),
      graceMs: opts.graceMs,
      pollMs: opts.pollMs,
      platform: {
        log: (level, msg) => {
          if (level !== "info") this.log(`  [relay ${level}] ${msg}`);
        },
        // The relay's outgoing SMS land in this simulated phone's inbox.
        sendSms: async (to, body) => {
          const v = verifyRelayText(body, [this.relayKey.publicKey]);
          this.inbox.push({ to, text: v.text, verified: v.verified, at: Date.now() });
          m.inc("sms alerts received");
          m.inc("sms segments received", segments(body));
          this.log(`\n  📱 SMS from relay ${v.verified ? "[signature ok]" : "[UNVERIFIED]"}: ${v.text}`);
        },
        onEvent: (e) => {
          if (e.type === "guards") m.inc("relay ticks");
          if (e.type === "armed") m.mark("relay armed", e.reason);
          if (e.type === "rescued") m.mark("rescue confirmed", e.signature.slice(0, 8));
          if (e.type === "cancelled") m.mark("guard cancelled", e.signature.slice(0, 8));
          if (e.type === "stopped") m.mark("rescue stopped by user");
          if (e.type === "error") m.inc("relay errors");
          opts.onEvent?.(e);
        },
      },
    });
    // Time every relay polling round.
    const tick = this.relay.tick.bind(this.relay);
    this.relay.tick = (now?: number) => m.time("relay tick", () => tick(now));
    this.relay.start();
    return this.relay;
  }

  stopRelay() {
    this.relay?.stop();
    this.relay = null;
  }

  /** Registers this phone's number with the relay so alerts come by SMS. */
  async registerPhoneWithRelay(g: GuardAccount) {
    return this.textRelay(encodePhoneCommand("R", g.address, g.nonce, this.phone));
  }

  safeAta(mint: PublicKey, safeWallet = this.safe.publicKey) {
    return getAssociatedTokenAddressSync(mint, safeWallet, true);
  }

  async safeBalance(mint: PublicKey) {
    return this.conn
      .getTokenAccountBalance(this.safeAta(mint))
      .then((r) => Number(r.value.uiAmount ?? 0))
      .catch(() => 0);
  }
}

export const short = (k: PublicKey | string) => {
  const s = typeof k === "string" ? k : k.toBase58();
  return `${s.slice(0, 4)}..${s.slice(-4)}`;
};
export { explorerTx, GuardStatus, TriggerKind };

/** GSM-7 segments: 160 chars single, 153 per part when split. */
export const segments = (s: string) => (s.length <= 160 ? 1 : Math.ceil(s.length / 153));

function smsKind(body: string) {
  const t = body.trim();
  if (t.startsWith("FS1 C")) return "kill switch";
  if (t.startsWith("FS1 R")) return "register";
  if (t.startsWith("FS1 S")) return "signed stop";
  if (/^stop/i.test(t)) return "STOP";
  if (/^(\?|ask)/i.test(t)) return "ask";
  return "other";
}
