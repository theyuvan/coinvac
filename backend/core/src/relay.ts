/**
 * Relay engine. Platform-neutral: the Android foreground service and the Node
 * backup relay both run this, and plug in SMS, push and storage.
 *
 * Loop: load active guards -> one CoinGecko fetch per watched token -> evaluate
 * -> warn the owner (SMS + push) -> wait the grace period unless STOP -> rescue.
 */
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import { CoinGecko } from "./coingecko";
import {
  GuardStatus,
  PROGRAM_ID,
  TriggerKind,
  cancelByPhoneIxs,
  explorerTx,
  fetchGuard,
  fetchGuards,
  fetchRelay,
  rescueIxs,
  type GuardAccount,
} from "./program";
import { buildReport } from "./report";
import { HELP_TEXT, normalizeNumber, parseInbound, signRelayText, verifyPhoneCommand } from "./sms";
import { evaluate, needs, type Snapshot, type Verdict } from "./triggers";

export interface KV {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  del(key: string): Promise<void>;
}

export class MemoryKV implements KV {
  private m = new Map<string, string>();
  async get(k: string) {
    return this.m.get(k) ?? null;
  }
  async set(k: string, v: string) {
    this.m.set(k, v);
  }
  async del(k: string) {
    this.m.delete(k);
  }
}

export interface RelayPlatform {
  /** Send an SMS (multipart is fine). Absent on internet-only relays. */
  sendSms?(to: string, body: string): Promise<void>;
  /** Push to the guard owner's app (e.g. via the proxy's /notify). */
  push?(guard: PublicKey, title: string, body: string): Promise<void>;
  /** When the owner sent STOP over the internet (proxy /stop), in ms; 0 if not. */
  stoppedAt?(guard: PublicKey): Promise<number>;
  log(level: "info" | "warn" | "error", msg: string, extra?: unknown): void;
  /** Called on every state change, for the app's UI. */
  onEvent?(e: RelayEvent): void;
}

export type RelayEvent =
  | { type: "guards"; count: number }
  | { type: "armed"; guard: string; reason: string; rescueAt: number }
  | { type: "stopped"; guard: string }
  | { type: "rescued"; guard: string; signature: string }
  | { type: "cancelled"; guard: string; signature: string }
  | { type: "error"; message: string };

export interface RelayConfig {
  connection: Connection;
  coingecko: CoinGecko;
  relayKeypair: Keypair;
  platform: RelayPlatform;
  store?: KV;
  programId?: PublicKey;
  /** Time between the warning and the rescue. Default 5 min. */
  graceMs?: number;
  /** Polling interval. Default 30 s (proxy caches CoinGecko 20 s). */
  pollMs?: number;
  /** How much history to keep per token. Default 2 h. */
  historyMs?: number;
  /** Save price history in the store, for relays that restart between rounds (e.g. a cloud alarm). */
  persistHistory?: boolean;
}

interface Pending {
  guard: string;
  reason: string;
  reasonCode: number;
  rescueAt: number;
  warned: boolean;
}

const k = {
  phone: (guard: string) => `phone:${guard}`,
  pending: (guard: string) => `pending:${guard}`,
  stopped: (guard: string) => `stopped:${guard}`,
  history: (mint: string) => `history:${mint}`,
  pendingIndex: "pending:index",
};

export class RelayEngine {
  readonly conn: Connection;
  readonly cg: CoinGecko;
  readonly key: Keypair;
  readonly programId: PublicKey;
  private p: RelayPlatform;
  private store: KV;
  private graceMs: number;
  private pollMs: number;
  private historyMs: number;
  private persistHistory: boolean;
  private history = new Map<string, Snapshot[]>();
  private symbols = new Map<string, string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private ticking = false;

  constructor(cfg: RelayConfig) {
    this.conn = cfg.connection;
    this.cg = cfg.coingecko;
    this.key = cfg.relayKeypair;
    this.p = cfg.platform;
    this.store = cfg.store ?? new MemoryKV();
    this.programId = cfg.programId ?? PROGRAM_ID;
    this.graceMs = cfg.graceMs ?? 5 * 60_000;
    this.pollMs = cfg.pollMs ?? 30_000;
    this.historyMs = cfg.historyMs ?? 2 * 3600_000;
    this.persistHistory = cfg.persistHistory ?? false;
  }

  // ---------------------------------------------------------------- lifecycle

  async isRegistered(): Promise<boolean> {
    return (await fetchRelay(this.conn, this.key.publicKey, this.programId)) !== null;
  }

  start() {
    if (this.running) return;
    this.running = true;
    const loop = async () => {
      if (!this.running) return;
      await this.tick().catch((e) => this.fail("tick", e));
      if (this.running) this.timer = setTimeout(loop, this.pollMs);
    };
    void loop();
  }

  stop() {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
  }

  /** One polling round. Safe to call manually (e.g. from an Android WorkManager job). */
  async tick(now = Date.now()): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const guards = await fetchGuards(this.conn, { status: GuardStatus.Active, programId: this.programId });
      this.p.onEvent?.({ type: "guards", count: guards.length });

      const byMint = new Map<string, GuardAccount[]>();
      for (const g of guards) {
        const m = g.watchMint.toBase58();
        byMint.set(m, [...(byMint.get(m) ?? []), g]);
      }

      for (const [mint, gs] of byMint) {
        try {
          await this.sample(mint, gs, now);
        } catch (e) {
          this.fail(`sample ${mint}`, e);
          continue;
        }
        for (const g of gs) await this.consider(g, now);
      }
      await this.firePending(now, new Set(guards.map((g) => g.address.toBase58())));
    } finally {
      this.ticking = false;
    }
  }

  // ---------------------------------------------------------------- data

  private async sample(mint: string, guards: GuardAccount[], now: number) {
    const want = guards.map((g) => needs(g.triggerKind));
    const token = await this.cg.token(mint);
    this.symbols.set(mint, token.symbol);
    const snap: Snapshot = { at: now, priceUsd: token.priceUsd, reserveUsd: token.reserveUsd };
    if (want.some((w) => w.holders)) snap.holders = await this.cg.topHolders(mint, 40).catch(() => undefined);
    if (want.some((w) => w.removals) && token.topPool) {
      snap.removals = await this.cg.liquidityEvents(token.topPool, "remove", 50).catch(() => null);
    }
    if (this.persistHistory && !this.history.has(mint)) {
      const saved = await this.store.get(k.history(mint));
      if (saved) this.history.set(mint, JSON.parse(saved) as Snapshot[]);
    }
    const hist = (this.history.get(mint) ?? []).filter((s) => s.at >= now - this.historyMs);
    hist.push(snap);
    this.history.set(mint, hist);
    if (this.persistHistory) await this.store.set(k.history(mint), JSON.stringify(hist));
  }

  /** Exposed for tests and for the app's "why" screen. */
  verdict(g: GuardAccount, now = Date.now(), notBefore = 0): Verdict {
    const mint = g.watchMint.toBase58();
    // Only judge on data seen since the guard existed (no firing on old history).
    const from = Math.max(g.createdAt * 1000 - 60_000, notBefore);
    const hist = (this.history.get(mint) ?? []).filter((s) => s.at >= from);
    return evaluate(
      { triggerKind: g.triggerKind as TriggerKind, thresholdBps: g.thresholdBps, windowSecs: g.windowSecs },
      hist,
      now,
      this.symbols.get(mint) ?? "token"
    );
  }

  private async consider(g: GuardAccount, now: number) {
    const id = g.address.toBase58();
    if (await this.store.get(k.pending(id))) return;
    const stoppedAt = Number((await this.store.get(k.stopped(id))) ?? 0);
    // After a STOP, stay quiet for one window, then judge only on fresh data.
    if (stoppedAt && now - stoppedAt < g.windowSecs * 1000) return;
    const v = this.verdict(g, now, stoppedAt);
    if (!v.fire) return;
    const pending: Pending = { guard: id, reason: v.reason, reasonCode: v.reasonCode, rescueAt: now + this.graceMs, warned: false };
    await this.savePending(pending);
    this.p.log("info", `armed ${id}: ${v.reason}`);
    this.p.onEvent?.({ type: "armed", guard: id, reason: v.reason, rescueAt: pending.rescueAt });
    await this.warn(g, pending);
  }

  private async warn(g: GuardAccount, pending: Pending) {
    const mins = Math.max(1, Math.round(this.graceMs / 60_000));
    const text = `${pending.reason}. Moving your funds to your safe wallet in ${mins} min. Reply STOP to cancel. Data: CoinGecko`;
    await this.notify(g.address, "Coinvac: danger detected", text);
    pending.warned = true;
    await this.savePending(pending);
  }

  private async firePending(now: number, active: Set<string>) {
    for (const id of await this.pendingIds()) {
      const raw = await this.store.get(k.pending(id));
      if (!raw) continue;
      const pending = JSON.parse(raw) as Pending;
      if (!active.has(id)) {
        // Cancelled, rescued by another relay, or closed.
        await this.clearPending(id);
        continue;
      }
      // A STOP sent over the internet reaches every relay, SMS or not.
      const remoteStop = await this.p.stoppedAt?.(new PublicKey(id)).catch(() => 0);
      if (remoteStop && remoteStop >= pending.rescueAt - this.graceMs) {
        this.p.log("info", `stopped ${id} by the owner over the internet`);
        await this.stopPending(id);
        continue;
      }
      if (now < pending.rescueAt) continue;
      const guard = await fetchGuard(this.conn, new PublicKey(id));
      if (!guard || guard.status !== GuardStatus.Active) {
        await this.clearPending(id);
        continue;
      }
      try {
        const sig = await this.rescue(guard, pending.reasonCode);
        await this.clearPending(id);
        this.p.onEvent?.({ type: "rescued", guard: id, signature: sig });
        await this.notify(guard.address, "Coinvac: funds moved to safety", `Rescued: funds are in your safe wallet. ${explorerTx(sig)}`);
      } catch (e) {
        // Another relay may have won the race: that is fine, the guard is no longer active.
        const after = await fetchGuard(this.conn, guard.address).catch(() => null);
        if (!after || after.status !== GuardStatus.Active) await this.clearPending(id);
        this.fail(`rescue ${id}`, e);
      }
    }
  }

  // ---------------------------------------------------------------- onchain

  async rescue(guard: GuardAccount, reasonCode: number): Promise<string> {
    return this.send(rescueIxs(guard, this.key.publicKey, reasonCode, this.programId));
  }

  async send(ixs: TransactionInstruction[]): Promise<string> {
    const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 5_000 }), ...ixs);
    const { blockhash, lastValidBlockHeight } = await this.conn.getLatestBlockhash("confirmed");
    tx.recentBlockhash = blockhash;
    tx.feePayer = this.key.publicKey;
    tx.sign(this.key);
    const sig = await this.conn.sendRawTransaction(tx.serialize(), { maxRetries: 5 });
    await confirmByPolling(this.conn, sig, lastValidBlockHeight);
    return sig;
  }

  // ---------------------------------------------------------------- inbound SMS

  /**
   * Handle an incoming SMS. Returns the reply text (already relay-signed), or
   * null for no reply. The platform sends the reply back to `from`.
   */
  async handleSms(from: string, body: string): Promise<string | null> {
    const number = normalizeNumber(from);
    const msg = parseInbound(body);
    const sign = (t: string) => signRelayText(t, this.key.secretKey);

    switch (msg.type) {
      case "phone": {
        const { cmd } = msg;
        const guard = await fetchGuard(this.conn, cmd.guard);
        if (!guard) return sign("Coinvac: guard not found.");
        if (!verifyPhoneCommand(cmd, guard.phoneKey) || cmd.nonce !== guard.nonce) {
          return sign("Coinvac: signature not valid for this guard. Nothing changed.");
        }
        const id = guard.address.toBase58();
        if (cmd.op === "R") {
          await this.store.set(k.phone(id), number);
          return sign(`Coinvac relay: alerts for guard ${id.slice(0, 6)} will come to this number.`);
        }
        if (cmd.op === "S") {
          // Answer with what is true onchain: another relay may have rescued already.
          if (guard.status === GuardStatus.Rescued)
            return sign(`Coinvac: too late, guard ${id.slice(0, 6)} was already rescued to your safe wallet.`);
          if (guard.status !== GuardStatus.Active) return sign(`Coinvac: guard ${id.slice(0, 6)} is already off.`);
          const wasPending = !!(await this.store.get(k.pending(id)));
          await this.stopPending(id);
          return sign(
            wasPending
              ? `Coinvac: rescue stopped for guard ${id.slice(0, 6)} on this relay. Guard stays on.`
              : `Coinvac: no rescue pending on this relay for guard ${id.slice(0, 6)}. Guard stays on.`
          );
        }
        // Cancel: submit onchain; the program re-verifies the same signature.
        if (guard.status !== GuardStatus.Active) return sign("Coinvac: guard already inactive.");
        try {
          const sig = await this.submitPhoneCancel(guard, cmd.signature);
          return sign(`Coinvac: guard ${id.slice(0, 6)} is OFF. ${explorerTx(sig)}`);
        } catch (e) {
          this.fail("cancel", e);
          return sign("Coinvac: cancel failed onchain, try again or text another relay.");
        }
      }
      case "stop": {
        const stopped: string[] = [];
        for (const id of await this.pendingIds()) {
          if ((await this.store.get(k.phone(id))) === number) {
            await this.stopPending(id);
            stopped.push(id.slice(0, 6));
          }
        }
        return sign(stopped.length ? `Coinvac: rescue stopped (${stopped.join(", ")}).` : "Coinvac: no pending rescue for this number.");
      }
      case "ask": {
        try {
          const r = await buildReport(this.cg, msg.query);
          return sign(r ? r.text : `No Solana token found for "${msg.query}". Data: CoinGecko`);
        } catch (e) {
          this.fail("ask", e);
          return sign("Coinvac: report unavailable right now.");
        }
      }
      case "help":
        return sign(HELP_TEXT);
      default:
        return null;
    }
  }

  async submitPhoneCancel(guard: GuardAccount, signature: Uint8Array): Promise<string> {
    const sig = await this.send(
      cancelByPhoneIxs(guard.address, guard.nonce, guard.phoneKey, signature, this.key.publicKey, true, this.programId)
    );
    const id = guard.address.toBase58();
    await this.clearPending(id);
    this.p.onEvent?.({ type: "cancelled", guard: id, signature: sig });
    return sig;
  }

  // ---------------------------------------------------------------- helpers

  private async notify(guard: PublicKey, title: string, body: string) {
    const id = guard.toBase58();
    const number = await this.store.get(k.phone(id));
    const jobs: Promise<unknown>[] = [];
    if (number && this.p.sendSms) jobs.push(this.p.sendSms(number, signRelayText(body, this.key.secretKey)));
    if (this.p.push) jobs.push(this.p.push(guard, title, body));
    const res = await Promise.allSettled(jobs);
    for (const r of res) if (r.status === "rejected") this.fail("notify", r.reason);
    if (jobs.length === 0) this.p.log("info", `[no channel for ${id}] ${body}`);
  }

  private async stopPending(id: string) {
    await this.store.set(k.stopped(id), String(Date.now()));
    await this.clearPending(id);
    this.p.onEvent?.({ type: "stopped", guard: id });
  }

  private async pendingIds(): Promise<string[]> {
    return JSON.parse((await this.store.get(k.pendingIndex)) ?? "[]");
  }

  private async savePending(p: Pending) {
    await this.store.set(k.pending(p.guard), JSON.stringify(p));
    const ids = new Set(await this.pendingIds());
    ids.add(p.guard);
    await this.store.set(k.pendingIndex, JSON.stringify([...ids]));
  }

  private async clearPending(id: string) {
    await this.store.del(k.pending(id));
    const ids = (await this.pendingIds()).filter((x) => x !== id);
    await this.store.set(k.pendingIndex, JSON.stringify(ids));
  }

  private fail(where: string, e: unknown) {
    const message = `${where}: ${(e as Error)?.message ?? String(e)}`;
    this.p.log("error", message);
    this.p.onEvent?.({ type: "error", message });
  }
}

/** Confirmation without websockets (the proxy only forwards HTTP JSON-RPC). */
export async function confirmByPolling(conn: Connection, sig: string, lastValidBlockHeight: number, intervalMs = 1500) {
  for (;;) {
    const { value } = await conn.getSignatureStatuses([sig]);
    const s = value[0];
    if (s?.err) throw new Error(`transaction failed: ${JSON.stringify(s.err)}`);
    if (s && (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized")) return;
    const height = await conn.getBlockHeight("confirmed");
    if (height > lastValidBlockHeight) throw new Error("transaction expired");
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}
