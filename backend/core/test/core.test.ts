import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Keypair, PublicKey } from "@solana/web3.js";
import {
  ACCOUNT,
  GUARD_SIZE,
  GUARD_STATUS_OFFSET,
  GuardStatus,
  IX,
  TriggerKind,
  cancelByPhoneIxs,
  createGuardIx,
  decodeGuard,
  decodeRelay,
  guardPda,
  rescueIxs,
  u64le,
  type GuardAccount,
} from "../src/program";
import {
  encodePhoneCommand,
  newPhoneKey,
  parseInbound,
  signRelayText,
  verifyPhoneCommand,
  verifyRelayText,
} from "../src/sms";
import { evaluate, price, type Snapshot } from "../src/triggers";
import { notifyMessage, signNotify, signPushRegister, pushRegisterMessage, verifySig } from "../src/push";
import { MemoryKV, RelayEngine } from "../src/relay";

const snake = (s: string) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const disc = (s: string) => [...createHash("sha256").update(s).digest().subarray(0, 8)];

test("instruction and account discriminators match Anchor's scheme", () => {
  for (const [name, bytes] of Object.entries(IX)) assert.deepEqual([...bytes], disc(`global:${snake(name)}`), name);
  for (const [name, bytes] of Object.entries(ACCOUNT)) assert.deepEqual([...bytes], disc(`account:${name}`), name);
});

function fakeGuardData(g: Partial<GuardAccount> & { status: number }) {
  const d = Buffer.alloc(GUARD_SIZE);
  Buffer.from(ACCOUNT.Guard).copy(d, 0);
  let o = 8;
  for (const k of [g.owner!, g.tokenAccount!, g.mint!, g.safeWallet!, g.phoneKey!, g.watchMint!]) {
    k.toBuffer().copy(d, o);
    o += 32;
  }
  d.writeUInt8(g.triggerKind!, o++);
  d.writeUInt16LE(g.thresholdBps!, o);
  o += 2;
  d.writeUInt32LE(g.windowSecs!, o);
  o += 4;
  d.writeBigUInt64LE(g.amount!, o);
  o += 8;
  assert.equal(o, GUARD_STATUS_OFFSET);
  d.writeUInt8(g.status, o++);
  d.writeBigUInt64LE(g.nonce!, o);
  o += 8;
  d.writeBigInt64LE(BigInt(g.createdAt!), o);
  o += 8;
  PublicKey.default.toBuffer().copy(d, o);
  o += 32;
  d.writeUInt8(0, o++);
  d.writeUInt8(255, o++);
  assert.equal(o, GUARD_SIZE);
  return d;
}

const pk = () => Keypair.generate().publicKey;

function sampleGuard(): GuardAccount {
  const tokenAccount = pk();
  const data = fakeGuardData({
    owner: pk(),
    tokenAccount,
    mint: pk(),
    safeWallet: pk(),
    phoneKey: newPhoneKey().publicKey,
    watchMint: pk(),
    triggerKind: TriggerKind.PriceMove,
    thresholdBps: 50,
    windowSecs: 600,
    amount: 5_000_000n,
    status: GuardStatus.Active,
    nonce: 123456789n,
    createdAt: 1_765_000_000,
  });
  return decodeGuard(guardPda(tokenAccount), data);
}

test("Guard layout decodes round-trip", () => {
  const g = sampleGuard();
  assert.equal(g.thresholdBps, 50);
  assert.equal(g.windowSecs, 600);
  assert.equal(g.amount, 5_000_000n);
  assert.equal(g.status, GuardStatus.Active);
  assert.equal(g.nonce, 123456789n);
  assert.equal(g.createdAt, 1_765_000_000);
});

test("Relay layout decodes the variable-length sms number", () => {
  const authority = pk();
  const num = Buffer.from("+919876543210");
  const d = Buffer.concat([
    Buffer.from(ACCOUNT.Relay),
    authority.toBuffer(),
    Buffer.from(Uint32Array.of(num.length).buffer),
    num,
    Buffer.from(new BigInt64Array([1700000000n]).buffer),
    Buffer.from(Uint32Array.of(3).buffer),
    Buffer.from(Uint32Array.of(1).buffer),
    Buffer.of(254),
  ]);
  const r = decodeRelay(pk(), d);
  assert.equal(r.smsNumber, "+919876543210");
  assert.equal(r.rescueCount, 3);
  assert.equal(r.cancelCount, 1);
});

test("create_guard data is disc + 3 pubkeys + u8 + u16 + u32 + u64", () => {
  const ix = createGuardIx({
    owner: pk(),
    tokenAccount: pk(),
    mint: pk(),
    safeWallet: pk(),
    phoneKey: pk(),
    watchMint: pk(),
    triggerKind: TriggerKind.LiquidityPull,
    thresholdBps: 3000,
    windowSecs: 900,
    amount: 10n ** 7n,
  });
  assert.equal(ix.data.length, 8 + 96 + 1 + 2 + 4 + 8);
  assert.equal(ix.keys.length, 7);
  assert.ok(ix.keys[4].isSigner);
});

test("rescue destination is always the safe wallet's ATA", () => {
  const g = sampleGuard();
  const relay = pk();
  const [ataIx, rescueIx] = rescueIxs(g, relay, 4);
  assert.ok(ataIx.keys[2].pubkey.equals(g.safeWallet)); // ATA owner
  assert.ok(rescueIx.keys[5].pubkey.equals(ataIx.keys[1].pubkey));
  assert.equal(rescueIx.data[8], 4);
});

test("SMS cancel fits one SMS, round-trips, and verifies only with the phone key", () => {
  const key = newPhoneKey();
  const guard = pk();
  const sms = encodePhoneCommand("C", guard, 42n, key);
  assert.ok(sms.length <= 160, `length ${sms.length}`);
  const parsed = parseInbound(sms);
  assert.equal(parsed.type, "phone");
  if (parsed.type !== "phone") return;
  assert.equal(parsed.cmd.op, "C");
  assert.ok(parsed.cmd.guard.equals(guard));
  assert.equal(parsed.cmd.nonce, 42n);
  assert.ok(verifyPhoneCommand(parsed.cmd, key.publicKey));
  assert.ok(!verifyPhoneCommand(parsed.cmd, newPhoneKey().publicKey));
  // A cancel signature cannot be reused as a register or stop.
  assert.ok(!verifyPhoneCommand({ ...parsed.cmd, op: "R" }, key.publicKey));
});

test("SMS cancel builds the Ed25519 + cancel instructions", () => {
  const key = newPhoneKey();
  const guard = pk();
  const parsed = parseInbound(encodePhoneCommand("C", guard, 7n, key));
  if (parsed.type !== "phone") throw new Error();
  const [ed, cancel] = cancelByPhoneIxs(guard, 7n, key.publicKey, parsed.cmd.signature, pk(), true);
  assert.equal(ed.programId.toBase58(), "Ed25519SigVerify111111111111111111111111111");
  // The Ed25519 instruction must reference its own data (index 0xFFFF), which the program requires.
  assert.equal(ed.data.readUInt16LE(4), 0xffff);
  assert.equal(ed.data.readUInt16LE(8), 0xffff);
  assert.equal(ed.data.readUInt16LE(14), 0xffff);
  assert.deepEqual([...cancel.data], [...IX.cancelGuardByPhone]);
});

test("parse STOP, Ask and junk", () => {
  assert.deepEqual(parseInbound(" stop "), { type: "stop" });
  assert.deepEqual(parseInbound("? bonk"), { type: "ask", query: "bonk" });
  assert.deepEqual(parseInbound("ASK DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"), {
    type: "ask",
    query: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  });
  assert.equal(parseInbound("FS1 C notbase64!!").type, "unknown");
  assert.equal(parseInbound("hello").type, "unknown");
});

test("relay-signed SMS verifies against the relay key only", () => {
  const relay = Keypair.generate();
  const signed = signRelayText("Liquidity pulled on XYZ. Data: CoinGecko", relay.secretKey);
  assert.ok(verifyRelayText(signed, [pk(), relay.publicKey]).verified);
  assert.ok(!verifyRelayText(signed, [pk()]).verified);
  assert.ok(!verifyRelayText(signed.replace("XYZ", "ABC"), [relay.publicKey]).verified);
  assert.ok(!verifyRelayText("no signature", [relay.publicKey]).verified);
});

test("push register and notify signatures", () => {
  const key = newPhoneKey();
  const guard = pk();
  const reg = signPushRegister(guard, "ExponentPushToken[abc]", key.secret);
  assert.ok(verifySig(reg.sig, pushRegisterMessage(guard, reg.token), key.publicKey));
  const relay = Keypair.generate();
  const n = signNotify(guard, "t", "b", relay, 1000);
  assert.ok(verifySig(n.sig, notifyMessage(guard, 1000, "t", "b"), relay.publicKey));
  assert.ok(!verifySig(n.sig, notifyMessage(guard, 1001, "t", "b"), relay.publicKey));
});

// ---------------------------------------------------------------- triggers

const T0 = 1_765_000_000_000;
const s = (min: number, p: Partial<Snapshot>): Snapshot => ({ at: T0 + min * 60_000, priceUsd: null, reserveUsd: null, ...p });

test("price move fires on a 0.5% move either way, not on noise", () => {
  const rule = { triggerKind: TriggerKind.PriceMove, thresholdBps: 50, windowSecs: 600 };
  const quiet = [s(0, { priceUsd: 1 }), s(1, { priceUsd: 1.002 }), s(2, { priceUsd: 0.999 })];
  assert.equal(evaluate(rule, quiet, T0 + 2 * 60_000).fire, false);
  const up = [...quiet, s(3, { priceUsd: 1.006 })];
  const v = evaluate(rule, up, T0 + 3 * 60_000, "XYZ");
  assert.equal(v.fire, true);
  assert.equal(v.reasonCode, 4);
  assert.match(v.reason, /XYZ price up/);
});

test("price drop ignores rises and old samples outside the window", () => {
  const rule = { triggerKind: TriggerKind.PriceDrop, thresholdBps: 2000, windowSecs: 300 };
  const h = [s(0, { priceUsd: 10 }), s(10, { priceUsd: 5 }), s(11, { priceUsd: 5.1 })];
  assert.equal(evaluate(rule, h, T0 + 11 * 60_000).fire, false); // the 10 is 11 min old
  const crash = [s(0, { priceUsd: 10 }), s(1, { priceUsd: 7 })];
  const v = evaluate(rule, crash, T0 + 60_000);
  assert.equal(v.fire, true);
  assert.equal(v.reasonCode, 3);
});

test("liquidity pull fires on reserve drop and on remove events", () => {
  const rule = { triggerKind: TriggerKind.LiquidityPull, thresholdBps: 3000, windowSecs: 900 };
  const drop = [s(0, { reserveUsd: 100_000 }), s(1, { reserveUsd: 95_000 }), s(2, { reserveUsd: 40_000 })];
  assert.equal(evaluate(rule, drop, T0 + 2 * 60_000).fire, true);
  const ev = [
    s(0, { reserveUsd: 60_000 }),
    s(1, {
      reserveUsd: 60_000, // aggregate not updated yet
      removals: [{ kind: "remove", txHash: "x", at: T0 + 30_000, volumeUsd: 40_000 }],
    }),
  ];
  const v = evaluate(rule, ev, T0 + 60_000, "XYZ");
  assert.equal(v.fire, true);
  assert.match(v.reason, /\$40K removed/);
});

test("holder dump fires when a top holder sells a share of supply", () => {
  const rule = { triggerKind: TriggerKind.HolderDump, thresholdBps: 300, windowSecs: 3600 };
  const h1 = [
    { rank: 1, address: "AAAA1111", amount: 0, pct: 12 },
    { rank: 2, address: "BBBB2222", amount: 0, pct: 5 },
    { rank: 3, address: "CCCC3333", amount: 0, pct: 2 },
  ];
  const h2 = [
    { rank: 1, address: "BBBB2222", amount: 0, pct: 5 },
    { rank: 2, address: "AAAA1111", amount: 0, pct: 4 },
    { rank: 3, address: "CCCC3333", amount: 0, pct: 2 },
  ];
  assert.equal(evaluate(rule, [s(0, { holders: h1 }), s(1, { holders: h1 })], T0 + 60_000).fire, false);
  const v = evaluate(rule, [s(0, { holders: h1 }), s(1, { holders: h2 })], T0 + 60_000);
  assert.equal(v.fire, true);
  assert.equal(v.reasonCode, 2);
  // Holder dropping out of the list counts down to the smallest listed share.
  const h3 = h2.filter((h) => h.address !== "AAAA1111");
  assert.equal(evaluate(rule, [s(0, { holders: h1 }), s(1, { holders: h3 })], T0 + 60_000).fire, true);
});

test("price formatting for micro-caps", () => {
  assert.equal(price(0.0021), "$0.0021");
  assert.equal(price(0.0000213), "$0.000021");
  assert.equal(price(12.345), "$12.35");
});

// ---------------------------------------------------------------- relay SMS handling (no network)

test("relay answers a bad-signature cancel without touching the chain", async () => {
  const g = sampleGuard();
  const relay = Keypair.generate();
  const conn = { getAccountInfo: async () => ({ data: fakeGuardDataFrom(g) }) } as any;
  const engine = new RelayEngine({
    connection: conn,
    coingecko: {} as any,
    relayKeypair: relay,
    platform: { log: () => {} },
    store: new MemoryKV(),
  });
  const forged = encodePhoneCommand("C", g.address, g.nonce, newPhoneKey());
  const reply = await engine.handleSms("+1 555 0100", forged);
  assert.ok(reply);
  const v = verifyRelayText(reply!, [relay.publicKey]);
  assert.ok(v.verified);
  assert.match(v.text, /signature not valid/);
});

function fakeGuardDataFrom(g: GuardAccount) {
  return fakeGuardData({ ...g, status: g.status });
}

test("u64le", () => {
  assert.deepEqual([...u64le(258n)], [2, 1, 0, 0, 0, 0, 0, 0]);
});
