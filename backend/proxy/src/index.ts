/**
 * Coinvac proxy (Cloudflare Worker).
 *
 * Keeps every secret out of the APK:
 *   GET  /cg/<path>?<query>   -> https://pro-api.coingecko.com/api/v3/<path> with the API key, edge-cached
 *   POST /rpc                 -> keyed devnet JSON-RPC
 *   POST /faucet {wallet}     -> 0.05 devnet SOL + 10 demo USDC from a prefunded wallet
 *   POST /push/register       -> store an Expo push token for a guard (signed by the guard's phone key)
 *   POST /notify              -> a registered relay pushes to a guard's owner (signed by the relay key)
 *   POST /cancel {sms}        -> internet kill switch: submits a phone-signed cancel (fee paid by the faucet wallet)
 *   GET  /health
 */
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToInstruction,
  getAssociatedTokenAddressSync,
  getMint,
} from "@solana/spl-token";
import bs58 from "bs58";
import {
  GuardStatus,
  PROGRAM_ID,
  cancelByPhoneIxs,
  confirmByPolling,
  explorerTx,
  fetchGuard,
  fetchRelay,
  notifyMessage,
  parseInbound,
  pushRegisterMessage,
  verifyPhoneCommand,
  verifySig,
  type NotifyRequest,
  type PushRegisterRequest,
} from "@failsafe/core";

export interface Env {
  CG_API_KEY: string;
  RPC_URL?: string;
  FAUCET_SECRET_KEY?: string;
  DEMO_MINT?: string;
  CG_CACHE_SECONDS?: string;
  FAUCET_SOL?: string;
  FAUCET_TOKENS?: string;
  PROGRAM_ID?: string;
  /** Optional KV namespace for push tokens (wrangler.toml [[kv_namespaces]] binding PUSH_KV). */
  PUSH_KV?: KVNamespace;
  /** Always-on cloud relay (Durable Object) and its key (secret, JSON byte array). */
  RELAY?: DurableObjectNamespace;
  RELAY_SECRET_KEY?: string;
}

export { CloudRelay } from "./relay-do";

const cloudRelay = (env: Env) => env.RELAY!.get(env.RELAY!.idFromName("main"));

const CG_BASE = "https://pro-api.coingecko.com/api/v3";
const PUBLIC_DEVNET = "https://api.devnet.solana.com";

/** Only the CoinGecko data Coinvac uses can be reached through the proxy. */
const CG_ALLOW = [
  /^\/ping$/,
  /^\/simple\/price$/,
  /^\/onchain\/simple\/networks\/solana\/token_price\/[A-Za-z0-9,]+$/,
  /^\/onchain\/networks\/solana\/tokens\/[A-Za-z0-9]+$/,
  /^\/onchain\/networks\/solana\/tokens\/[A-Za-z0-9]+\/(info|top_holders|pools)$/,
  /^\/onchain\/networks\/solana\/pools\/[A-Za-z0-9]+$/,
  /^\/onchain\/networks\/solana\/pools\/[A-Za-z0-9]+\/(liquidity_events|trades)$/,
  /^\/onchain\/networks\/solana\/pools\/[A-Za-z0-9]+\/ohlcv\/(day|hour|minute|second)$/,
  /^\/search$/,
  /^\/onchain\/search\/pools$/,
];

/** Airdrops go through /faucet instead; everything else is passed to the keyed RPC. */
const RPC_DENY = new Set(["requestAirdrop"]);

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "content-type",
};

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...CORS, ...extra },
  });
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });

    try {
      if (url.pathname === "/health") return json({ ok: true, attribution: "Data: CoinGecko" });
      if (url.pathname.startsWith("/cg/") && req.method === "GET") return await coingecko(req, url, env, ctx);
      if (url.pathname === "/rpc" && req.method === "POST") return await rpc(req, env);
      if (url.pathname === "/faucet" && req.method === "POST") return await faucet(req, env);
      if (url.pathname === "/push/register" && req.method === "POST") return await pushRegister(req, env);
      if (url.pathname === "/notify" && req.method === "POST") return await notify(req, env);
      if (url.pathname === "/cancel" && req.method === "POST") return await cancel(req, env);
      if (url.pathname === "/stop" && req.method === "POST") return await stop(req, env);
      if (url.pathname === "/stop" && req.method === "GET") return await stopStatus(url, env);
      if (url.pathname === "/relay/status" && req.method === "GET" && env.RELAY)
        return withCors(await cloudRelay(env).fetch("https://relay/status"));
      return json({ error: "not_found" }, 404);
    } catch (e) {
      return json({ error: "internal", message: (e as Error).message }, 500);
    }
  },

  /** Cron (every minute): make sure the cloud relay's 30 s alarm is running. */
  async scheduled(_c: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    if (env.RELAY) ctx.waitUntil(cloudRelay(env).fetch("https://relay/kick").then(() => undefined));
  },
};

function withCors(r: Response): Response {
  const out = new Response(r.body, r);
  for (const [k, v] of Object.entries(CORS)) out.headers.set(k, v);
  return out;
}

async function coingecko(req: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  const path = url.pathname.slice(3); // strip "/cg"
  if (!CG_ALLOW.some((r) => r.test(path))) return json({ error: "path_not_allowed", path }, 403);
  if (!env.CG_API_KEY) return json({ error: "proxy_not_configured" }, 500);

  // Shared edge cache: many relays polling the same token cost one upstream call per window.
  const cacheKey = new Request(`https://cg-cache${path}${url.search}`, { method: "GET" });
  // The Cache API may be missing (e.g. inside the cloud relay's Durable Object): then skip caching.
  const cache = (globalThis as unknown as { caches?: { default: Cache } }).caches?.default;
  const hit = cache ? await cache.match(cacheKey).catch(() => undefined) : undefined;
  if (hit) {
    const r = new Response(hit.body, hit);
    r.headers.set("x-failsafe-cache", "hit");
    return r;
  }

  const upstream = await fetch(`${CG_BASE}${path}${url.search}`, {
    headers: { "x-cg-pro-api-key": env.CG_API_KEY, accept: "application/json" },
  });
  const body = await upstream.text();
  const ttl = Number(env.CG_CACHE_SECONDS ?? "20");
  const res = new Response(body, {
    status: upstream.status,
    headers: {
      "content-type": "application/json",
      "cache-control": `public, max-age=${ttl}`,
      "x-failsafe-cache": "miss",
      "x-attribution": "Data: CoinGecko",
      ...CORS,
    },
  });
  if (upstream.ok && cache) ctx.waitUntil(cache.put(cacheKey, res.clone()).catch(() => {}));
  return res;
}

async function rpc(req: Request, env: Env): Promise<Response> {
  const text = await req.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return json({ error: "bad_json" }, 400);
  }
  const calls = Array.isArray(parsed) ? parsed : [parsed];
  if (calls.length > 20) return json({ error: "batch_too_large" }, 400);
  for (const c of calls) {
    const m = (c as { method?: string }).method;
    if (!m || RPC_DENY.has(m)) return json({ error: "method_not_allowed", method: m }, 403);
  }
  const upstream = await fetch(env.RPC_URL || PUBLIC_DEVNET, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: text,
  });
  return new Response(upstream.body, {
    status: upstream.status,
    headers: { "content-type": "application/json", ...CORS },
  });
}

function loadKeypair(secret: string): Keypair {
  const s = secret.trim();
  const bytes = s.startsWith("[") ? Uint8Array.from(JSON.parse(s)) : bs58.decode(s);
  return Keypair.fromSecretKey(bytes);
}

async function faucet(req: Request, env: Env): Promise<Response> {
  if (!env.FAUCET_SECRET_KEY || !env.DEMO_MINT) return json({ error: "faucet_not_configured" }, 503);
  const { wallet } = (await req.json().catch(() => ({}))) as { wallet?: string };
  let to: PublicKey;
  try {
    to = new PublicKey(wallet ?? "");
  } catch {
    return json({ error: "bad_wallet" }, 400);
  }

  const conn = new Connection(env.RPC_URL || PUBLIC_DEVNET, "confirmed");
  const payer = loadKeypair(env.FAUCET_SECRET_KEY);
  const mint = new PublicKey(env.DEMO_MINT);
  const solAmount = Math.round(Number(env.FAUCET_SOL ?? "0.05") * LAMPORTS_PER_SOL);

  // Abuse guard without storage: only top up wallets that are actually low.
  const [bal, mintInfo] = await Promise.all([conn.getBalance(to), getMint(conn, mint)]);
  const ata = getAssociatedTokenAddressSync(mint, to, true);
  const tokenBal = await conn.getTokenAccountBalance(ata).then((r) => Number(r.value.uiAmount ?? 0)).catch(() => 0);
  const tokens = Number(env.FAUCET_TOKENS ?? "10");
  if (bal >= solAmount && tokenBal >= tokens) {
    return json({ error: "already_funded", sol: bal / LAMPORTS_PER_SOL, tokens: tokenBal }, 429);
  }

  const tx = new Transaction();
  if (bal < solAmount) {
    tx.add(SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: to, lamports: solAmount - bal }));
  }
  if (tokenBal < tokens) {
    tx.add(createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, ata, to, mint));
    const raw = BigInt(Math.round((tokens - tokenBal) * 10 ** mintInfo.decimals));
    tx.add(createMintToInstruction(mint, ata, payer.publicKey, raw));
  }
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash();
  tx.recentBlockhash = blockhash;
  tx.feePayer = payer.publicKey;
  tx.sign(payer);
  const sig = await conn.sendRawTransaction(tx.serialize());
  // Poll over HTTP (Workers have no websockets). The app re-checks balances, so a slow
  // confirmation is not an error: the transfer was already sent.
  await confirmByPolling(conn, sig, lastValidBlockHeight).catch(() => {});
  return json({ ok: true, signature: sig, mint: mint.toBase58(), tokenAccount: ata.toBase58() });
}

// ------------------------------------------------------------------ push + internet cancel

const programId = (env: Env) => (env.PROGRAM_ID ? new PublicKey(env.PROGRAM_ID) : PROGRAM_ID);
const rpcConn = (env: Env) => new Connection(env.RPC_URL || PUBLIC_DEVNET, "confirmed");

function pubkeyOrNull(s: unknown): PublicKey | null {
  try {
    return new PublicKey(String(s));
  } catch {
    return null;
  }
}

async function pushRegister(req: Request, env: Env): Promise<Response> {
  if (!env.PUSH_KV) return json({ error: "push_not_configured" }, 503);
  const b = (await req.json().catch(() => ({}))) as Partial<PushRegisterRequest>;
  const guard = pubkeyOrNull(b.guard);
  if (!guard || !b.token || !b.sig || b.token.length > 200) return json({ error: "bad_request" }, 400);
  const g = await fetchGuard(rpcConn(env), guard);
  if (!g || !g.owner) return json({ error: "guard_not_found" }, 404);
  if (!verifySig(b.sig, pushRegisterMessage(guard, b.token), g.phoneKey)) return json({ error: "bad_signature" }, 401);
  await env.PUSH_KV.put(`push:${guard.toBase58()}`, b.token, { expirationTtl: 60 * 60 * 24 * 60 });
  return json({ ok: true });
}

async function notify(req: Request, env: Env): Promise<Response> {
  if (!env.PUSH_KV) return json({ error: "push_not_configured" }, 503);
  const b = (await req.json().catch(() => ({}))) as Partial<NotifyRequest>;
  const guard = pubkeyOrNull(b.guard);
  const relay = pubkeyOrNull(b.relay);
  if (!guard || !relay || !b.sig || typeof b.ts !== "number" || !b.title || !b.body) return json({ error: "bad_request" }, 400);
  if (Math.abs(Date.now() - b.ts) > 5 * 60_000) return json({ error: "stale" }, 401);
  if (!verifySig(b.sig, notifyMessage(guard, b.ts, b.title, b.body), relay)) return json({ error: "bad_signature" }, 401);
  if (!(await fetchRelay(rpcConn(env), relay, programId(env)))) return json({ error: "not_a_relay" }, 403);
  const token = await env.PUSH_KV.get(`push:${guard.toBase58()}`);
  if (!token) return json({ error: "no_push_token" }, 404);
  // One push per guard per message: several relays may report the same event.
  const dedupe = `sent:${guard.toBase58()}:${b.title}`;
  if (await env.PUSH_KV.get(dedupe)) return json({ ok: true, deduped: true });
  await env.PUSH_KV.put(dedupe, "1", { expirationTtl: 120 });
  const r = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      to: token,
      title: b.title,
      body: b.body,
      priority: "high",
      channelId: "failsafe-alerts",
      data: { guard: guard.toBase58(), relay: relay.toBase58() },
    }),
  });
  return json({ ok: r.ok, expo: await r.json().catch(() => null) }, r.ok ? 200 : 502);
}

/**
 * STOP over the internet: the owner's phone-key-signed STOP is recorded here so every
 * relay (with SMS or not) skips the pending rescue. Nothing changes onchain.
 */
async function stop(req: Request, env: Env): Promise<Response> {
  if (!env.PUSH_KV) return json({ error: "stop_not_configured" }, 503);
  const { sms } = (await req.json().catch(() => ({}))) as { sms?: string };
  const parsed = parseInbound(String(sms ?? ""));
  if (parsed.type !== "phone" || parsed.cmd.op !== "S") return json({ error: "not_a_stop" }, 400);
  const g = await fetchGuard(rpcConn(env), parsed.cmd.guard);
  if (!g) return json({ error: "guard_not_found" }, 404);
  if (parsed.cmd.nonce !== g.nonce || !verifyPhoneCommand(parsed.cmd, g.phoneKey)) return json({ error: "bad_signature" }, 401);
  if (g.status !== GuardStatus.Active) return json({ ok: false, status: GuardStatus[g.status] });
  const at = Date.now();
  await env.PUSH_KV.put(`stop:${g.address.toBase58()}`, String(at), { expirationTtl: 60 * 60 });
  return json({ ok: true, stoppedAt: at });
}

async function stopStatus(url: URL, env: Env): Promise<Response> {
  const guard = pubkeyOrNull(url.searchParams.get("guard") ?? undefined);
  if (!guard) return json({ error: "bad_request" }, 400);
  const at = env.PUSH_KV ? await env.PUSH_KV.get(`stop:${guard.toBase58()}`) : null;
  return json({ stoppedAt: at ? Number(at) : 0 });
}

async function cancel(req: Request, env: Env): Promise<Response> {
  if (!env.FAUCET_SECRET_KEY) return json({ error: "cancel_not_configured" }, 503);
  const { sms } = (await req.json().catch(() => ({}))) as { sms?: string };
  const parsed = parseInbound(String(sms ?? ""));
  if (parsed.type !== "phone" || parsed.cmd.op !== "C") return json({ error: "not_a_cancel" }, 400);
  const conn = rpcConn(env);
  const g = await fetchGuard(conn, parsed.cmd.guard);
  if (!g) return json({ error: "guard_not_found" }, 404);
  if (g.status !== GuardStatus.Active) return json({ ok: true, alreadyInactive: true, status: GuardStatus[g.status] });
  // Check before paying fees; the program checks the same signature again onchain.
  if (parsed.cmd.nonce !== g.nonce || !verifyPhoneCommand(parsed.cmd, g.phoneKey)) return json({ error: "bad_signature" }, 401);
  const payer = loadKeypair(env.FAUCET_SECRET_KEY);
  const tx = new Transaction().add(
    ...cancelByPhoneIxs(g.address, g.nonce, g.phoneKey, parsed.cmd.signature, payer.publicKey, false, programId(env))
  );
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash();
  tx.recentBlockhash = blockhash;
  tx.feePayer = payer.publicKey;
  tx.sign(payer);
  const sig = await conn.sendRawTransaction(tx.serialize());
  await confirmByPolling(conn, sig, lastValidBlockHeight);
  return json({ ok: true, signature: sig, explorer: explorerTx(sig) });
}
