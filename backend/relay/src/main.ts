/**
 * Backup relay for Node (laptop, VPS or CI). Same engine as the Android relay
 * mode; it has no SIM, so it alerts by push and accepts "SMS" over a local HTTP
 * inbox (handy for testing the SMS protocol without a phone).
 *
 *   npm run relay
 *
 * Env: PROXY_URL, RELAY_SMS_NUMBER, POLL_MS, GRACE_MS, INBOX_PORT, RELAY_KEYPAIR
 */
import { createServer } from "node:http";
import { resolve } from "node:path";
import { LAMPORTS_PER_SOL, Transaction } from "@solana/web3.js";
import { RelayEngine, confirmByPolling, proxyPush, proxyStopCheck, registerRelayIx } from "@failsafe/core";
import { FileKV, KEYS, PROGRAM, PROXY_URL, coingecko, connection, keypair, keypairFromFile } from "./env";

const conn = connection();
const relay = process.env.RELAY_KEYPAIR ? keypairFromFile(process.env.RELAY_KEYPAIR) : keypair("relay");
const log = (level: string, msg: string, extra?: unknown) =>
  console[level === "error" ? "error" : "log"](`${new Date().toISOString()} ${level.padEnd(5)} ${msg}`, extra ?? "");

const engine = new RelayEngine({
  connection: conn,
  coingecko: coingecko(),
  relayKeypair: relay,
  programId: PROGRAM,
  store: new FileKV(resolve(KEYS, `relay-state-${relay.publicKey.toBase58().slice(0, 8)}.json`)),
  pollMs: Number(process.env.POLL_MS ?? 30_000),
  graceMs: Number(process.env.GRACE_MS ?? 5 * 60_000),
  platform: {
    log,
    push: proxyPush(PROXY_URL, relay),
    stoppedAt: proxyStopCheck(PROXY_URL),
    onEvent: (e) => log("info", `event ${e.type}`, e),
  },
});

async function ensureRegistered() {
  if (await engine.isRegistered()) return;
  const bal = await conn.getBalance(relay.publicKey);
  if (bal < 0.01 * LAMPORTS_PER_SOL) {
    log("warn", `relay ${relay.publicKey.toBase58()} has ${bal / LAMPORTS_PER_SOL} SOL; fund it on devnet (https://faucet.solana.com) then restart`);
    process.exit(1);
  }
  const tx = new Transaction().add(registerRelayIx(relay.publicKey, process.env.RELAY_SMS_NUMBER ?? "", undefined, PROGRAM));
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash();
  tx.recentBlockhash = blockhash;
  tx.feePayer = relay.publicKey;
  tx.sign(relay);
  const sig = await conn.sendRawTransaction(tx.serialize());
  await confirmByPolling(conn, sig, lastValidBlockHeight);
  log("info", `registered relay ${relay.publicKey.toBase58()} (${sig})`);
}

function startInbox(port: number) {
  createServer(async (req, res) => {
    if (req.method !== "POST" || req.url !== "/sms") {
      res.writeHead(404).end();
      return;
    }
    let raw = "";
    for await (const c of req) raw += c;
    try {
      const { from, body } = JSON.parse(raw);
      const reply = await engine.handleSms(String(from), String(body));
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ reply }));
    } catch (e) {
      res.writeHead(400).end(JSON.stringify({ error: (e as Error).message }));
    }
  }).listen(port, "127.0.0.1", () => log("info", `SMS test inbox on http://127.0.0.1:${port}/sms`));
}

log("info", `relay ${relay.publicKey.toBase58()} program ${PROGRAM.toBase58()} proxy ${PROXY_URL}`);
await ensureRegistered();
startInbox(Number(process.env.INBOX_PORT ?? 8788));
engine.start();
process.on("SIGINT", () => {
  engine.stop();
  process.exit(0);
});
