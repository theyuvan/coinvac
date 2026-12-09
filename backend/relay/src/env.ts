import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { CoinGecko, PROGRAM_ID, type KV } from "@failsafe/core";

/** Repo root (backend/relay/src -> ../../..). */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export const KEYS = resolve(ROOT, "keys");

/** Minimal .env loader (root .env), no dependency. */
export function loadEnv() {
  const p = resolve(ROOT, ".env");
  if (!existsSync(p)) return;
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

loadEnv();

export const PROXY_URL = (process.env.PROXY_URL ?? "http://127.0.0.1:8787").replace(/\/+$/, "");
export const PROGRAM = new PublicKey(process.env.PROGRAM_ID ?? PROGRAM_ID.toBase58());

/** All chain access goes through the proxy's keyed RPC unless RPC_URL overrides it. */
export function connection(): Connection {
  return new Connection(process.env.RPC_URL || `${PROXY_URL}/rpc`, {
    commitment: "confirmed",
    disableRetryOnRateLimit: false,
  });
}

export const coingecko = () => new CoinGecko(PROXY_URL);

export function keypair(name: string, create = true): Keypair {
  const p = resolve(KEYS, `${name}.json`);
  if (existsSync(p)) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, "utf8"))));
  if (!create) throw new Error(`missing key ${p}`);
  mkdirSync(KEYS, { recursive: true });
  const k = Keypair.generate();
  writeFileSync(p, JSON.stringify(Array.from(k.secretKey)), { mode: 0o600 });
  return k;
}

export function keypairFromFile(path: string): Keypair {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8"))));
}

/** JSON-file KV so pending rescues and phone registrations survive restarts. */
export class FileKV implements KV {
  private data: Record<string, string>;
  constructor(private path: string) {
    this.data = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  }
  async get(k: string) {
    return this.data[k] ?? null;
  }
  async set(k: string, v: string) {
    this.data[k] = v;
    this.flush();
  }
  async del(k: string) {
    delete this.data[k];
    this.flush();
  }
  private flush() {
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, JSON.stringify(this.data, null, 1));
  }
}
