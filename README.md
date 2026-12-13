# Coinvac

Your wallet's emergency system that works when you can't. You set guards on tokens you hold; relay phones watch those tokens with CoinGecko data; if liquidity is pulled, a top holder dumps or the price collapses, a relay moves your funds to **your own** safe wallet. A Solana program makes any other destination impossible. One SMS, even with no internet, kills a guard.

Long Tail hackathon, Seeker Mobile Apps track. Solana devnet.

> Status: complete on devnet. Android app (Coinvac APK), Anchor program, Cloudflare proxy with an always-on cloud relay, Node relay and CLI. Tested end to end on a phone with Phantom: guards, push alerts, rescue, STOP and the kill switch over the internet and over SMS with no internet.

## Repo layout

```
backend/
  program/        Anchor program + tests
  proxy/          Cloudflare Worker: holds the CoinGecko + RPC keys; nothing secret ships in the APK
  core/           shared TypeScript: program client, CoinGecko client, triggers, SMS protocol, relay engine
  relay/          Node backup relay, admin CLI, live smoke test
frontend/
  modules/failsafe-sms/   Expo native module (Kotlin): SMS send/receive, headless SMS task, Relay mode service
                          (the Expo app is scaffolded into frontend/ next; Expo autolinks modules/)
cli/              terminal stand-in for the app: interactive + scripted end-to-end run with metrics
docs/             local notes (gitignored)
.github/workflows CI: builds and tests the program, uploads failsafe.so
```

## Setup

Requirements: Node 20+. For the program: Rust, Solana CLI 1.18+, Anchor 0.30.1 (Linux, macOS or WSL), or just push to GitHub and let [the CI workflow](.github/workflows/program.yml) build and test it (it uploads a deployable `failsafe.so`).

```bash
npm install
cp .env.example .env
cp backend/proxy/.dev.vars.example backend/proxy/.dev.vars   # your CoinGecko key; gitignored
npm run proxy:dev                            # proxy on http://127.0.0.1:8787
npm run smoke                                # live CoinGecko + devnet check through the proxy
npm test                                     # core unit tests
```

The repo's pre-commit hook (`git config core.hooksPath .githooks`) refuses commits that contain a CoinGecko key or a keypair file.

### Deploy the program (devnet)

```bash
cd backend/program
anchor build
anchor deploy --provider.cluster devnet      # uses target/deploy/failsafe-keypair.json (gitignored; back it up)
anchor test                                  # local validator
```

The program id `4k7JLo3yCZmDFTFZu4pcW7XNZipMeYbCmo1vUQQ36g8Q` is declared in `backend/program/programs/failsafe/src/lib.rs`, `Anchor.toml` and `backend/core/src/program.ts`. If you deploy under another id, run `anchor keys sync` and set `PROGRAM_ID` in `.env` (or update `backend/core/src/program.ts`).

### Deploy the proxy

```bash
cd backend/proxy
npx wrangler login
npx wrangler secret put CG_API_KEY
npx wrangler secret put RPC_URL              # keyed devnet RPC, e.g. Helius free tier
npx wrangler secret put FAUCET_SECRET_KEY    # from `npm run admin -- faucet-setup`
npx wrangler secret put DEMO_MINT
npx wrangler kv namespace create PUSH_KV     # then uncomment the binding in wrangler.toml
npx wrangler secret put RELAY_SECRET_KEY < ../../keys/cloud-relay.json   # a registered relay key (see below)
npx wrangler deploy
```

### Always-on cloud relay

The proxy also runs a relay: the same `RelayEngine` as the phone and Node relays, inside a Durable Object ([relay-do.ts](backend/proxy/src/relay-do.ts)). An alarm runs a round every 30 s, a cron re-arms it every minute, and price history and pending rescues are kept in the object's storage. Guards stay covered when every relay phone is off. It has no SIM, so it alerts by push and takes STOP over the internet. Check it at `GET /relay/status`; the app shows the same status in the Relay tab.

Its key is a normal relay key: generate a keypair, fund it with about 0.3 devnet SOL, register it (`register_relay`, open registry) and store it as the `RELAY_SECRET_KEY` secret.

### Bring up the network

```bash
npm run admin -- init            # open relay registry (needs devnet SOL on keys/admin.json)
npm run admin -- faucet-setup    # faucet wallet + demo USDC mint, written to backend/proxy/.dev.vars
npm run relay                    # registers this relay onchain, then watches guards
npm run admin -- demo-guard      # a test user guards 10 demo USDC on BONK price ±0.5% / 10 min
npm run admin -- status
npm run admin -- cancel-sms      # prints the one-SMS kill switch for the demo guard
```

Test the SMS protocol without a phone: the Node relay exposes `POST http://127.0.0.1:8788/sms {"from","body"}` and returns its signed reply.

## Test the backend from the CLI

The CLI plays the app: a local keypair stands in for the MWA wallet, it holds the phone key, simulates the SMS phone, and can run Relay mode in-process. Keys and metrics go to `cli/.state/` (gitignored).

```bash
npm run proxy:dev          # terminal 1
npm run cli                # terminal 2: interactive menu, you type the inputs
npm run cli -- e2e         # scripted end-to-end run + metrics report
npm run cli -- e2e --token BONK --threshold 0.02 --window 10 --grace 20 --poll 10 --timeout 15
```

The e2e run checks: proxy and CoinGecko health, Ask report, setup warnings, proxy cache, test funds, relay registration, guard creation, phone registration and Ask over SMS, a rescue to a thief's wallet being refused onchain, a real CoinGecko-triggered rescue landing in the safe wallet, the SMS kill switch, a rescue after cancel being refused, and closing both guards. It prints per-operation latency (p50/p95/max), proxy cache hit rate, SMS segment counts, and the key flow times (detect, rescue, end to end, kill switch). Onchain steps are skipped while the program is not deployed.

## Install the app

Download the signed APK (`Coinvac-1.0.0.apk`) and install it on any Android 8+ phone (arm64, armv7 and x86_64 builds inside). Install Phantom, switch it to devnet, then use **Test funds** in the app for devnet SOL and demo USDC.

Build it yourself (Windows paths shown; a short folder such as `C:\f` avoids path-length errors):

```bash
cd frontend
npx expo prebuild -p android
cd android
EXPO_PUBLIC_PROXY_URL=https://<your-worker>.workers.dev NODE_ENV=production \
  ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a,x86_64
```

Release signing reads `-P` properties for the keystore (kept outside git in `keys/`).

## How CoinGecko API is used

CoinGecko data decides when to move someone's money. All calls go through the proxy (`/cg/*`, allowlisted paths, 20 s shared edge cache so many relays cost one upstream call). Network id `solana`.

| Use | Endpoint |
| --- | --- |
| Price, total liquidity, top pool (every poll) | `/onchain/networks/solana/tokens/{address}?include=top_pools` |
| Liquidity pulled trigger | `/onchain/networks/solana/pools/{pool}/liquidity_events?kind=remove` (PumpSwap, Meteora DAMM v2) plus reserve drop from the token endpoint |
| Top holder dump trigger | `/onchain/networks/solana/tokens/{address}/top_holders?holders=40`, compared across polls |
| Price drop / move triggers | token price history within the guard's window |
| Guard setup warnings, Ask report | `/onchain/networks/solana/tokens/{address}/info` (mint/freeze authority, top-10 share, honeypot) |
| 24h change in reports | `/onchain/simple/networks/solana/token_price/{addresses}?include_24hr_price_change=true` |
| Fiat in alerts | `/simple/price?vs_currencies=usd,inr` |
| Ticker typed in an SMS | `/onchain/search/pools?network=solana` |

Every SMS, push and report carries "Data: CoinGecko".

## How Solana Mobile is used

- **Anchor program** ([lib.rs](backend/program/programs/failsafe/src/lib.rs)): `create_guard` approves the guard PDA as SPL delegate in the same instruction; `rescue` can only pay a token account owned by the guard's `safe_wallet`; `cancel_guard_by_phone` checks an Ed25519 program instruction (signature by the phone key over `"FSCANCEL" | guard | nonce`, offsets pinned to the same instruction) so an SMS can kill a guard.
- **Mobile Wallet Adapter / Seeker Connect** signs `create_guard`, `cancel_guard` and `close_guard` (app, next).
- **Phone key**: an Ed25519 key on the device that can only cancel. Losing it costs nothing.
- **Relay keys**: each relay signs its rescues and every SMS it sends, so the app can flag spoofed texts.

## Stopping a rescue

There are two ways to stop a guard, and neither asks for wallet approval. Both are signed by the **phone key** ([killswitch.ts](frontend/lib/killswitch.ts)), so they work when the wallet is unavailable. The phone key can turn guards off, but it can never move funds.

| Action | What it does | How it is delivered |
| --- | --- | --- |
| **STOP** | Cancels a pending rescue during the 5-minute grace period. The guard stays on. | This phone's relay (in-process), then internet (proxy `/stop` records it and every relay checks before rescuing), then SMS |
| **Kill switch** | Turns the guard off onchain (`cancel_guard_by_phone`). | This phone's relay, then internet (proxy `/cancel` submits it), then SMS |

### STOP and kill switch over SMS (no internet)

1. Each relay phone enters its SMS number in the Relay tab and taps **Save and publish**. The number is published onchain with the relay (`register_relay` the first time, `update_relay` for later changes, both signed by the relay key).
2. The app signs a short `FS1` command with the phone key and texts it to every known relay number. Airplane mode with SMS still on is enough.
3. The relay's headless SMS task wakes the app, checks the signature, and stops the rescue or cancels the guard. It replies by SMS to confirm, and the reply is signed by the relay key.
4. If SMS was allowed when the guard was created, relays also text the owner when the guard arms.

**RCS breaks SMS commands.** Messaging apps such as Google Messages send chats over RCS (internet) when they can, and Android never hands RCS messages to apps. Owners must reply to relays as plain SMS, so turn RCS chats off for relay numbers (Google Messages: Messages settings → RCS chats).

**Test it with one phone:** save your own number as the relay SMS number and allow SMS permission. STOP and the kill switch then text your own number, and the phone's relay receives and acts on them. Normal SMS charges apply. A real setup has relays on other phones. Relays without a SIM, such as the Node relay on a PC, can only take commands over the internet.

### STOP over the internet

The app sends the phone-key-signed STOP to the proxy (`POST /stop`). The proxy checks the signature and nonce against the guard and records the time. Before any rescue, every relay asks the proxy (`GET /stop?guard=`) and skips the rescue if the owner stopped it after it armed. Nothing changes onchain, so this works for relays without SMS, such as the Node relay on a PC.

## Security model (enforced by the program)

| Threat | Why it fails |
| --- | --- |
| Relay steals funds | `rescue` destination must be owned by `guard.safe_wallet` (test: "refuses a rescue to any wallet but the safe wallet") |
| Unregistered key fires a rescue | relay PDA must exist for the signer |
| Spoofed SMS cancel | Ed25519 signature by the guard's phone key, verified onchain |
| Replayed old cancel | message includes `guard.nonce` (slot at creation) |
| Spoofed relay SMS | every relay SMS carries the relay key's signature |
| Relay goes offline | any registered relay can rescue any active guard, and the cloud relay is always on |

Known v1 limits: one guard per token account (one SPL delegate); a plain `STOP` SMS reaches only the relay it is sent to, so the app's Stop button sends a signed `FS1 S` over the internet and by SMS to every relay.
