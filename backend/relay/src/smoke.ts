/** Live smoke test of the proxy + CoinGecko integration: npm run smoke [-- <token>] */
import { buildReport, setupWarnings } from "@failsafe/core";
import { PROXY_URL, coingecko, connection } from "./env";

const cg = coingecko();
const q = process.argv[2] ?? "BONK";
const health = await fetch(`${PROXY_URL}/health`).then((r) => r.json());
console.log("proxy", health);

const addr = await cg.resolve(q);
console.log(`resolve ${q} ->`, addr);
if (!addr) process.exit(1);

const t = await cg.token(addr);
console.log("token", t);
const info = await cg.tokenInfo(addr);
console.log("info", info, "warnings", setupWarnings(info, t.reserveUsd));
console.log("top holders", (await cg.topHolders(addr, 3)).map((h) => `${h.rank} ${h.address.slice(0, 6)} ${h.pct}%`));
if (t.topPool) console.log("liquidity events (top pool)", await cg.liquidityEvents(t.topPool, "remove", 3));
console.log("fiat", await cg.fiat(["solana"], ["usd", "inr"]));

const r = await buildReport(cg, q);
console.log(`\nAsk SMS (${r?.text.length} chars):\n${r?.text}\n`);

const conn = connection();
console.log("devnet via proxy: slot", await conn.getSlot());
