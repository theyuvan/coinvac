/**
 * Hand-written client for the Failsafe Anchor program. No Anchor runtime needed,
 * so it runs the same in React Native, Node and a Cloudflare Worker.
 * Discriminators = sha256("global:<ix>")[0..8] / sha256("account:<Name>")[0..8];
 * test/program.test.ts recomputes them.
 */
import {
  Ed25519Program,
  PublicKey,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SystemProgram,
  TransactionInstruction,
  type AccountInfo,
  type Connection,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";

export const PROGRAM_ID = new PublicKey("4k7JLo3yCZmDFTFZu4pcW7XNZipMeYbCmo1vUQQ36g8Q");

export const IX = {
  initialize: [175, 175, 109, 31, 13, 152, 155, 237],
  registerRelay: [138, 187, 162, 239, 27, 175, 152, 151],
  updateRelay: [189, 150, 21, 149, 44, 240, 239, 106],
  createGuard: [251, 254, 17, 198, 219, 218, 154, 99],
  rescue: [42, 111, 16, 88, 147, 101, 209, 62],
  cancelGuard: [148, 33, 185, 153, 73, 82, 44, 151],
  cancelGuardByPhone: [141, 246, 198, 171, 54, 104, 0, 49],
  closeGuard: [132, 144, 16, 147, 0, 23, 60, 158],
} as const;

export const ACCOUNT = {
  Config: [155, 12, 170, 224, 30, 250, 204, 130],
  Relay: [68, 174, 62, 107, 120, 176, 134, 128],
  Guard: [54, 187, 84, 137, 192, 15, 74, 248],
} as const;

export enum TriggerKind {
  LiquidityPull = 0,
  HolderDump = 1,
  PriceDrop = 2,
  PriceMove = 3,
}

export enum GuardStatus {
  Active = 0,
  Cancelled = 1,
  Rescued = 2,
}

/** Byte offset of Guard.status, for getProgramAccounts filters. */
export const GUARD_STATUS_OFFSET = 215;
export const GUARD_SIZE = 266;
export const CANCEL_TAG = new TextEncoder().encode("FSCANCEL");

// ------------------------------------------------------------------ PDAs

const enc = new TextEncoder();
export const configPda = (programId = PROGRAM_ID) =>
  PublicKey.findProgramAddressSync([enc.encode("config")], programId)[0];
export const relayPda = (authority: PublicKey, programId = PROGRAM_ID) =>
  PublicKey.findProgramAddressSync([enc.encode("relay"), authority.toBytes()], programId)[0];
export const guardPda = (tokenAccount: PublicKey, programId = PROGRAM_ID) =>
  PublicKey.findProgramAddressSync([enc.encode("guard"), tokenAccount.toBytes()], programId)[0];

// ------------------------------------------------------------------ byte helpers

class Writer {
  private parts: number[] = [];
  bytes(b: ArrayLike<number>) {
    for (let i = 0; i < b.length; i++) this.parts.push(b[i]);
    return this;
  }
  u8(v: number) {
    this.parts.push(v & 0xff);
    return this;
  }
  u16(v: number) {
    return this.u8(v).u8(v >> 8);
  }
  u32(v: number) {
    return this.u16(v & 0xffff).u16(v >>> 16);
  }
  u64(v: bigint) {
    for (let i = 0n; i < 8n; i++) this.parts.push(Number((v >> (8n * i)) & 0xffn));
    return this;
  }
  bool(v: boolean) {
    return this.u8(v ? 1 : 0);
  }
  pubkey(k: PublicKey) {
    return this.bytes(k.toBytes());
  }
  string(s: string) {
    const b = enc.encode(s);
    return this.u32(b.length).bytes(b);
  }
  build(): Buffer {
    return Buffer.from(this.parts);
  }
}

class Reader {
  constructor(private d: Uint8Array, public o = 0) {}
  u8() {
    return this.d[this.o++];
  }
  u16() {
    return this.u8() | (this.u8() << 8);
  }
  u32() {
    return (this.u16() | (this.u16() << 16)) >>> 0;
  }
  u64(): bigint {
    let v = 0n;
    for (let i = 0n; i < 8n; i++) v |= BigInt(this.d[this.o++]) << (8n * i);
    return v;
  }
  i64(): bigint {
    return BigInt.asIntN(64, this.u64());
  }
  bool() {
    return this.u8() !== 0;
  }
  pubkey() {
    const k = new PublicKey(this.d.subarray(this.o, this.o + 32));
    this.o += 32;
    return k;
  }
  string() {
    const n = this.u32();
    const s = new TextDecoder().decode(this.d.subarray(this.o, this.o + n));
    this.o += n;
    return s;
  }
}

export function u64le(v: bigint): Uint8Array {
  const out = new Uint8Array(8);
  for (let i = 0; i < 8; i++) out[i] = Number((v >> BigInt(8 * i)) & 0xffn);
  return out;
}

function hasDisc(data: Uint8Array, disc: readonly number[]) {
  return data.length >= 8 && disc.every((b, i) => data[i] === b);
}

// ------------------------------------------------------------------ accounts

export interface GuardAccount {
  address: PublicKey;
  owner: PublicKey;
  tokenAccount: PublicKey;
  mint: PublicKey;
  safeWallet: PublicKey;
  phoneKey: PublicKey;
  watchMint: PublicKey;
  triggerKind: TriggerKind;
  thresholdBps: number;
  windowSecs: number;
  amount: bigint;
  status: GuardStatus;
  nonce: bigint;
  createdAt: number;
  closedBy: PublicKey;
  reasonCode: number;
}

export function decodeGuard(address: PublicKey, data: Uint8Array): GuardAccount {
  if (!hasDisc(data, ACCOUNT.Guard)) throw new Error("not a Guard account");
  const r = new Reader(data, 8);
  return {
    address,
    owner: r.pubkey(),
    tokenAccount: r.pubkey(),
    mint: r.pubkey(),
    safeWallet: r.pubkey(),
    phoneKey: r.pubkey(),
    watchMint: r.pubkey(),
    triggerKind: r.u8(),
    thresholdBps: r.u16(),
    windowSecs: r.u32(),
    amount: r.u64(),
    status: r.u8(),
    nonce: r.u64(),
    createdAt: Number(r.i64()),
    closedBy: r.pubkey(),
    reasonCode: r.u8(),
  };
}

export interface RelayAccount {
  address: PublicKey;
  authority: PublicKey;
  smsNumber: string;
  registeredAt: number;
  rescueCount: number;
  cancelCount: number;
}

export function decodeRelay(address: PublicKey, data: Uint8Array): RelayAccount {
  if (!hasDisc(data, ACCOUNT.Relay)) throw new Error("not a Relay account");
  const r = new Reader(data, 8);
  return {
    address,
    authority: r.pubkey(),
    smsNumber: r.string(),
    registeredAt: Number(r.i64()),
    rescueCount: r.u32(),
    cancelCount: r.u32(),
  };
}

export interface ConfigAccount {
  admin: PublicKey;
  openRegistry: boolean;
  relayCount: number;
  guardCount: bigint;
}

export function decodeConfig(data: Uint8Array): ConfigAccount {
  if (!hasDisc(data, ACCOUNT.Config)) throw new Error("not a Config account");
  const r = new Reader(data, 8);
  return { admin: r.pubkey(), openRegistry: r.bool(), relayCount: r.u32(), guardCount: r.u64() };
}

const discB58 = (disc: readonly number[]) =>
  // bs58 of 8 bytes, computed once via PublicKey-free path
  bs58encode(Uint8Array.from(disc));

function bs58encode(bytes: Uint8Array): string {
  const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let s = "";
  while (n > 0n) {
    s = A[Number(n % 58n)] + s;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    s = "1" + s;
  }
  return s;
}

export async function fetchGuards(
  conn: Connection,
  opts: { status?: GuardStatus; owner?: PublicKey; programId?: PublicKey } = {}
): Promise<GuardAccount[]> {
  const filters: any[] = [{ memcmp: { offset: 0, bytes: discB58(ACCOUNT.Guard) } }];
  if (opts.owner) filters.push({ memcmp: { offset: 8, bytes: opts.owner.toBase58() } });
  if (opts.status !== undefined)
    filters.push({ memcmp: { offset: GUARD_STATUS_OFFSET, bytes: bs58encode(Uint8Array.of(opts.status)) } });
  const res = await conn.getProgramAccounts(opts.programId ?? PROGRAM_ID, { filters });
  return res.map((a) => decodeGuard(a.pubkey, a.account.data));
}

export async function fetchGuard(conn: Connection, guard: PublicKey): Promise<GuardAccount | null> {
  const info: AccountInfo<Buffer> | null = await conn.getAccountInfo(guard);
  return info ? decodeGuard(guard, info.data) : null;
}

export async function fetchRelays(conn: Connection, programId = PROGRAM_ID): Promise<RelayAccount[]> {
  const res = await conn.getProgramAccounts(programId, {
    filters: [{ memcmp: { offset: 0, bytes: discB58(ACCOUNT.Relay) } }],
  });
  return res.map((a) => decodeRelay(a.pubkey, a.account.data));
}

export async function fetchRelay(conn: Connection, authority: PublicKey, programId = PROGRAM_ID) {
  const addr = relayPda(authority, programId);
  const info = await conn.getAccountInfo(addr);
  return info ? decodeRelay(addr, info.data) : null;
}

// ------------------------------------------------------------------ instructions

const meta = (pubkey: PublicKey, isWritable = false, isSigner = false) => ({ pubkey, isWritable, isSigner });

export function initializeIx(admin: PublicKey, openRegistry: boolean, programId = PROGRAM_ID) {
  return new TransactionInstruction({
    programId,
    keys: [meta(configPda(programId), true), meta(admin, true, true), meta(SystemProgram.programId)],
    data: new Writer().bytes(IX.initialize).bool(openRegistry).build(),
  });
}

export function registerRelayIx(
  authority: PublicKey,
  smsNumber: string,
  admin?: PublicKey,
  programId = PROGRAM_ID
) {
  return new TransactionInstruction({
    programId,
    keys: [
      meta(configPda(programId), true),
      meta(relayPda(authority, programId), true),
      meta(authority, true, true),
      // Anchor optional account: the program id stands in for "None".
      admin ? meta(admin, false, true) : meta(programId),
      meta(SystemProgram.programId),
    ],
    data: new Writer().bytes(IX.registerRelay).string(smsNumber).build(),
  });
}

/** Changes the SMS number a registered relay publishes; signed by the relay key. */
export function updateRelayIx(authority: PublicKey, smsNumber: string, programId = PROGRAM_ID) {
  return new TransactionInstruction({
    programId,
    keys: [meta(relayPda(authority, programId), true), meta(authority, false, true)],
    data: new Writer().bytes(IX.updateRelay).string(smsNumber).build(),
  });
}

export interface CreateGuardParams {
  owner: PublicKey;
  tokenAccount: PublicKey;
  mint: PublicKey;
  safeWallet: PublicKey;
  phoneKey: PublicKey;
  watchMint: PublicKey;
  triggerKind: TriggerKind;
  thresholdBps: number;
  windowSecs: number;
  amount: bigint;
}

export function createGuardIx(p: CreateGuardParams, programId = PROGRAM_ID) {
  return new TransactionInstruction({
    programId,
    keys: [
      meta(configPda(programId), true),
      meta(guardPda(p.tokenAccount, programId), true),
      meta(p.tokenAccount, true),
      meta(p.mint),
      meta(p.owner, true, true),
      meta(TOKEN_PROGRAM_ID),
      meta(SystemProgram.programId),
    ],
    data: new Writer()
      .bytes(IX.createGuard)
      .pubkey(p.safeWallet)
      .pubkey(p.phoneKey)
      .pubkey(p.watchMint)
      .u8(p.triggerKind)
      .u16(p.thresholdBps)
      .u32(p.windowSecs)
      .u64(p.amount)
      .build(),
  });
}

/**
 * Rescue = [create safe wallet's ATA if missing (relay pays), rescue].
 * The destination is derived from the guard, so a relay cannot even express another one.
 */
export function rescueIxs(guard: GuardAccount, relayAuthority: PublicKey, reasonCode: number, programId = PROGRAM_ID) {
  const safeAta = getAssociatedTokenAddressSync(guard.mint, guard.safeWallet, true);
  return [
    createAssociatedTokenAccountIdempotentInstruction(relayAuthority, safeAta, guard.safeWallet, guard.mint),
    new TransactionInstruction({
      programId,
      keys: [
        meta(guard.address, true),
        meta(relayPda(relayAuthority, programId), true),
        meta(relayAuthority, false, true),
        meta(guard.tokenAccount, true),
        meta(guard.mint),
        meta(safeAta, true),
        meta(TOKEN_PROGRAM_ID),
      ],
      data: new Writer().bytes(IX.rescue).u8(reasonCode).build(),
    }),
  ];
}

export function cancelGuardIx(guard: PublicKey, owner: PublicKey, programId = PROGRAM_ID) {
  return new TransactionInstruction({
    programId,
    keys: [meta(guard, true), meta(owner, false, true)],
    data: Buffer.from(IX.cancelGuard),
  });
}

/** 48-byte message the phone key signs: "FSCANCEL" || guard || nonce (LE). */
export function cancelMessage(guard: PublicKey, nonce: bigint): Uint8Array {
  const m = new Uint8Array(48);
  m.set(CANCEL_TAG, 0);
  m.set(guard.toBytes(), 8);
  m.set(u64le(nonce), 40);
  return m;
}

/** [Ed25519 verify, cancel_guard_by_phone]. Must be in this order in one transaction. */
export function cancelByPhoneIxs(
  guard: PublicKey,
  nonce: bigint,
  phoneKey: PublicKey,
  signature: Uint8Array,
  submitter: PublicKey,
  submitterIsRelay: boolean,
  programId = PROGRAM_ID
) {
  return [
    Ed25519Program.createInstructionWithPublicKey({
      publicKey: phoneKey.toBytes(),
      message: cancelMessage(guard, nonce),
      signature,
    }),
    new TransactionInstruction({
      programId,
      keys: [
        meta(guard, true),
        submitterIsRelay ? meta(relayPda(submitter, programId), true) : meta(programId),
        meta(submitter, false, true),
        meta(SYSVAR_INSTRUCTIONS_PUBKEY),
      ],
      data: Buffer.from(IX.cancelGuardByPhone),
    }),
  ];
}

export function closeGuardIx(guard: PublicKey, tokenAccount: PublicKey, owner: PublicKey, programId = PROGRAM_ID) {
  return new TransactionInstruction({
    programId,
    keys: [meta(guard, true), meta(tokenAccount, true), meta(owner, true, true), meta(TOKEN_PROGRAM_ID)],
    data: Buffer.from(IX.closeGuard),
  });
}

export const explorerTx = (sig: string, cluster = "devnet") =>
  `https://explorer.solana.com/tx/${sig}?cluster=${cluster}`;

/** Anchor custom error codes (6000 + index), in lib.rs order. */
export const FAILSAFE_ERRORS = [
  "RegistryClosed",
  "SmsNumberTooLong",
  "ZeroAmount",
  "AmountExceedsBalance",
  "BadTrigger",
  "SafeWalletIsOwner",
  "GuardNotActive",
  "NotARelay",
  "WrongTokenAccount",
  "WrongMint",
  "NotSafeWallet",
  "DelegateRevoked",
  "NothingToRescue",
  "NotOwner",
  "MissingEd25519Ix",
  "BadEd25519Ix",
  "WrongPhoneKey",
  "WrongCancelMessage",
] as const;

/** Human name for a failed transaction's error, e.g. "NotSafeWallet (6010)". */
export function explainError(e: unknown): string {
  const s = String((e as Error)?.message ?? e);
  const m = /"Custom":(\d+)/.exec(s) ?? /custom program error: 0x([0-9a-f]+)/i.exec(s);
  if (!m) return s.slice(0, 160);
  const code = m[0].includes("0x") ? parseInt(m[1], 16) : Number(m[1]);
  const name = FAILSAFE_ERRORS[code - 6000] ?? (code >= 2000 && code < 3000 ? "Anchor constraint" : "custom error");
  return `${name} (${code})`;
}
