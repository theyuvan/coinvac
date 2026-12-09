/**
 * Failsafe SMS protocol. Plain GSM-7 text, so it fits one SMS on any phone.
 *
 * Phone -> relay (signed by the phone key, 104-byte payload, base64 = 140 chars):
 *   FS1 C <b64>   cancel: payload = guard(32) | nonce(8) | sig(64), sig over "FSCANCEL"|guard|nonce
 *                 (exactly the message the program verifies onchain)
 *   FS1 R <b64>   register this number for the guard's alerts, sig over "FSREGIST"|guard|nonce
 *   FS1 S <b64>   stop a pending rescue, sig over "FSSTOP\0\0"|guard|nonce
 *   STOP          stop, accepted from the number registered for the alert
 *   ? <token>     Ask: one-SMS health report for a ticker or mint address
 *
 * Relay -> phone: "<text>\n~<b64 ed25519 sig by relay key over text>"
 * The app checks the signature against the registered relay keys and shows
 * unsigned or wrongly signed messages as unverified.
 */
import { ed25519 } from "@noble/curves/ed25519";
import { base64 } from "@scure/base";
import { PublicKey } from "@solana/web3.js";
import { cancelMessage, u64le } from "./program";

export const PREFIX = "FS1";

export type PhoneOp = "C" | "R" | "S";
const TAGS: Record<PhoneOp, string> = { C: "FSCANCEL", R: "FSREGIST", S: "FSSTOP\0\0" };

export function phoneMessage(op: PhoneOp, guard: PublicKey, nonce: bigint): Uint8Array {
  if (op === "C") return cancelMessage(guard, nonce);
  const m = new Uint8Array(48);
  m.set(new TextEncoder().encode(TAGS[op]), 0);
  m.set(guard.toBytes(), 8);
  m.set(u64le(nonce), 40);
  return m;
}

// ---------------------------------------------------------------- phone key

export interface PhoneKey {
  secret: Uint8Array; // 32-byte ed25519 seed
  publicKey: PublicKey;
}

export function newPhoneKey(): PhoneKey {
  const secret = ed25519.utils.randomPrivateKey();
  return { secret, publicKey: new PublicKey(ed25519.getPublicKey(secret)) };
}

export function phoneKeyFromSecret(secret: Uint8Array): PhoneKey {
  return { secret, publicKey: new PublicKey(ed25519.getPublicKey(secret)) };
}

/** Build the one-SMS command. Works fully offline. */
export function encodePhoneCommand(op: PhoneOp, guard: PublicKey, nonce: bigint, key: PhoneKey): string {
  const sig = ed25519.sign(phoneMessage(op, guard, nonce), key.secret);
  const payload = new Uint8Array(104);
  payload.set(guard.toBytes(), 0);
  payload.set(u64le(nonce), 32);
  payload.set(sig, 40);
  return `${PREFIX} ${op} ${base64.encode(payload)}`;
}

export interface PhoneCommand {
  op: PhoneOp;
  guard: PublicKey;
  nonce: bigint;
  signature: Uint8Array;
}

export function verifyPhoneCommand(cmd: PhoneCommand, phoneKey: PublicKey): boolean {
  try {
    return ed25519.verify(cmd.signature, phoneMessage(cmd.op, cmd.guard, cmd.nonce), phoneKey.toBytes());
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- parsing

export type Inbound =
  | { type: "phone"; cmd: PhoneCommand }
  | { type: "stop" }
  | { type: "ask"; query: string }
  | { type: "help" }
  | { type: "unknown"; text: string };

export function parseInbound(body: string): Inbound {
  const text = body.trim();
  const m = /^FS1\s+([CRS])\s+([A-Za-z0-9+/=]+)$/.exec(text);
  if (m) {
    let bytes: Uint8Array;
    try {
      bytes = base64.decode(m[2]);
    } catch {
      return { type: "unknown", text };
    }
    if (bytes.length !== 104) return { type: "unknown", text };
    let nonce = 0n;
    for (let i = 7; i >= 0; i--) nonce = (nonce << 8n) | BigInt(bytes[32 + i]);
    return {
      type: "phone",
      cmd: {
        op: m[1] as PhoneOp,
        guard: new PublicKey(bytes.subarray(0, 32)),
        nonce,
        signature: bytes.slice(40, 104),
      },
    };
  }
  if (/^stop\b/i.test(text)) return { type: "stop" };
  const ask = /^(?:\?|ask\b)\s*(.+)$/i.exec(text);
  if (ask) return { type: "ask", query: ask[1].trim() };
  if (/^(help|fs)$/i.test(text)) return { type: "help" };
  return { type: "unknown", text };
}

// ---------------------------------------------------------------- relay-signed replies

export function signRelayText(text: string, relaySecret: Uint8Array): string {
  const seed = relaySecret.length === 64 ? relaySecret.subarray(0, 32) : relaySecret;
  const sig = ed25519.sign(new TextEncoder().encode(text), seed);
  return `${text}\n~${base64.encode(sig)}`;
}

export interface VerifiedText {
  text: string;
  verified: boolean;
  relay?: PublicKey;
}

/** Check a relay SMS against the known relay keys (from the onchain registry). */
export function verifyRelayText(body: string, relays: PublicKey[]): VerifiedText {
  const i = body.lastIndexOf("\n~");
  if (i < 0) return { text: body, verified: false };
  const text = body.slice(0, i);
  let sig: Uint8Array;
  try {
    sig = base64.decode(body.slice(i + 2).trim());
  } catch {
    return { text, verified: false };
  }
  const msg = new TextEncoder().encode(text);
  for (const r of relays) {
    try {
      if (ed25519.verify(sig, msg, r.toBytes())) return { text, verified: true, relay: r };
    } catch {
      /* try next */
    }
  }
  return { text, verified: false };
}

export function normalizeNumber(n: string): string {
  const d = n.replace(/[^\d+]/g, "");
  return d.startsWith("00") ? `+${d.slice(2)}` : d;
}

export const HELP_TEXT =
  "Failsafe relay. Text '? <token or address>' for a health report. Reply STOP to cancel a pending rescue.";
