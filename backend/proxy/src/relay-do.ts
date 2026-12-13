/**
 * Always-on cloud relay: the same RelayEngine as the phone and Node relays, running in
 * a Durable Object. An alarm runs one round every 30 s; a cron trigger re-arms the alarm
 * every minute in case it ever stops. Price history and pending rescues live in the
 * object's storage, so they survive restarts.
 *
 * It has no SIM: it alerts by push and honours STOP sent over the internet.
 */
import { DurableObject } from "cloudflare:workers";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { CoinGecko, RelayEngine, proxyPush, proxyStopCheck, type KV } from "@failsafe/core";
import worker, { type Env } from "./index";

const ROUND_MS = 30_000;
const SELF = "https://relay.internal";

export class CloudRelay extends DurableObject<Env> {
  private engine: RelayEngine | null = null;
  private last = { at: 0, guards: 0, error: "" };

  /** Calls the proxy's own routes in-process (a Worker cannot fetch its own URL). */
  private selfFetch = (input: RequestInfo | URL, init?: RequestInit) =>
    worker.fetch(new Request(String(input), init), this.env, {
      waitUntil: (p: Promise<unknown>) => this.ctx.waitUntil(p),
      passThroughOnException() {},
    } as unknown as ExecutionContext);

  private getEngine(): RelayEngine | null {
    if (this.engine) return this.engine;
    const secret = this.env.RELAY_SECRET_KEY;
    if (!secret) return null;
    const key = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(secret)));
    const storage = this.ctx.storage;
    const store: KV = {
      get: async (k) => (await storage.get<string>(k)) ?? null,
      set: async (k, v) => void (await storage.put(k, v)),
      del: async (k) => void (await storage.delete(k)),
    };
    this.engine = new RelayEngine({
      connection: new Connection(this.env.RPC_URL || "https://api.devnet.solana.com", "confirmed"),
      coingecko: new CoinGecko(SELF, this.selfFetch as typeof fetch),
      relayKeypair: key,
      programId: this.env.PROGRAM_ID ? new PublicKey(this.env.PROGRAM_ID) : undefined,
      store,
      persistHistory: true,
      platform: {
        log: (level, msg) => console[level === "error" ? "error" : "log"](`[cloud-relay] ${msg}`),
        push: proxyPush(SELF, key, this.selfFetch as typeof fetch),
        stoppedAt: proxyStopCheck(SELF, this.selfFetch as typeof fetch),
        onEvent: (e) => {
          if (e.type === "guards") this.last.guards = e.count;
          if (e.type === "error") this.last.error = e.message;
          if (e.type !== "guards") console.log(`[cloud-relay] event ${JSON.stringify(e)}`);
        },
      },
    });
    return this.engine;
  }

  async alarm(): Promise<void> {
    try {
      const engine = this.getEngine();
      if (engine) {
        this.last.error = "";
        await engine.tick();
        this.last.at = Date.now();
      }
    } catch (e) {
      this.last.error = (e as Error).message;
      console.error(`[cloud-relay] round failed: ${this.last.error}`);
    } finally {
      await this.ctx.storage.put("status", this.last);
      await this.ctx.storage.setAlarm(Date.now() + ROUND_MS);
    }
  }

  /** /kick re-arms the alarm; /status reports the last round. */
  async fetch(req: Request): Promise<Response> {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + 1_000);
    const engine = this.getEngine();
    if (!this.last.at) this.last = (await this.ctx.storage.get<typeof this.last>("status")) ?? this.last;
    return Response.json({
      configured: !!engine,
      relay: engine?.key.publicKey.toBase58() ?? null,
      lastRoundAt: this.last.at ? new Date(this.last.at).toISOString() : null,
      guardsWatched: this.last.guards,
      lastError: this.last.error || null,
      attribution: "Data: CoinGecko",
    });
  }
}
