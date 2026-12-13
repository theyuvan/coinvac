/**
 * Push over the internet path, via the proxy (which holds the Expo push tokens).
 *  - The app registers its push token for a guard, signed by the guard's phone key.
 *  - A relay asks the proxy to notify a guard's owner, signed by its relay key; the
 *    proxy checks that the relay is registered onchain.
 */
import { ed25519 } from "@noble/curves/ed25519";
import { base64 } from "@scure/base";
import type { Keypair, PublicKey } from "@solana/web3.js";
import { u64le } from "./program";

const te = new TextEncoder();

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export const pushRegisterMessage = (guard: PublicKey, token: string) =>
  concat(te.encode("FSPUSHRG"), guard.toBytes(), te.encode(token));

export const notifyMessage = (guard: PublicKey, ts: number, title: string, body: string) =>
  concat(te.encode("FSNOTIFY"), guard.toBytes(), u64le(BigInt(ts)), te.encode(`${title}\n${body}`));

export interface PushRegisterRequest {
  guard: string;
  token: string;
  sig: string; // base64, by phone key
}

export interface NotifyRequest {
  guard: string;
  relay: string;
  ts: number; // ms
  title: string;
  body: string;
  sig: string; // base64, by relay key
}

export function signPushRegister(guard: PublicKey, token: string, phoneSecret: Uint8Array): PushRegisterRequest {
  const sig = ed25519.sign(pushRegisterMessage(guard, token), phoneSecret);
  return { guard: guard.toBase58(), token, sig: base64.encode(sig) };
}

export function signNotify(guard: PublicKey, title: string, body: string, relay: Keypair, ts = Date.now()): NotifyRequest {
  const sig = ed25519.sign(notifyMessage(guard, ts, title, body), relay.secretKey.subarray(0, 32));
  return { guard: guard.toBase58(), relay: relay.publicKey.toBase58(), ts, title, body, sig: base64.encode(sig) };
}

export function verifySig(sigB64: string, msg: Uint8Array, key: PublicKey): boolean {
  try {
    return ed25519.verify(base64.decode(sigB64), msg, key.toBytes());
  } catch {
    return false;
  }
}

/** RelayPlatform.push implementation that goes through the proxy. */
export function proxyPush(proxyBase: string, relay: Keypair, fetchImpl: typeof fetch = fetch) {
  const base = proxyBase.replace(/\/+$/, "");
  return async (guard: PublicKey, title: string, body: string) => {
    const res = await fetchImpl(`${base}/notify`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(signNotify(guard, title, body, relay)),
    });
    // 404 = owner never registered a push token: not an error for the relay.
    if (!res.ok && res.status !== 404) throw new Error(`notify ${res.status}: ${await res.text()}`);
  };
}

/** Reads the time the owner sent STOP over the internet for a guard (proxy GET /stop). */
export function proxyStopCheck(proxyBase: string, fetchImpl: typeof fetch = fetch) {
  const base = proxyBase.replace(/\/+$/, "");
  return async (guard: PublicKey): Promise<number> => {
    const res = await fetchImpl(`${base}/stop?guard=${guard.toBase58()}`);
    if (!res.ok) return 0;
    const b = (await res.json()) as { stoppedAt?: number };
    return Number(b.stoppedAt ?? 0);
  };
}
