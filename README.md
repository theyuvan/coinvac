<p align="center">
  <img src="docs/images/logo.svg" alt="Coinvac" width="120">
</p>

<h1 align="center">Coinvac</h1>

<p align="center"><b>Your wallet's emergency exit. Set a guard on a Solana token you hold. Relay phones watch it with CoinGecko data, and if it rugs, your tokens move to your own safe wallet, even while you sleep or have no internet.</b></p>

<p align="center">
  <a href="https://github.com/theyuvan/coingecko/releases/latest/download/Coinvac-1.0.0.apk"><b>Download the APK</b></a> ·
  <a href="https://github.com/theyuvan/coingecko/releases/latest">Demo video</a> ·
  <a href="#try-it-in-five-minutes">Try it</a> ·
  <a href="#how-coingecko-api-is-used">CoinGecko</a> ·
  <a href="#how-solana-mobile-is-used">Solana Mobile</a>
</p>

<p align="center">
  <img alt="Android" src="https://img.shields.io/badge/Android-8%2B-121417?style=flat-square&labelColor=FF6A2B">
  <img alt="Solana devnet" src="https://img.shields.io/badge/Solana-devnet-121417?style=flat-square&labelColor=FF6A2B">
  <img alt="Mobile Wallet Adapter" src="https://img.shields.io/badge/wallet-MWA-121417?style=flat-square&labelColor=FF6A2B">
  <img alt="CoinGecko API" src="https://img.shields.io/badge/data-CoinGecko%20API-121417?style=flat-square&labelColor=FF6A2B">
</p>

<p align="center">
  <img src="docs/images/cover.jpg" alt="Coinvac: your wallet's emergency exit" width="100%">
</p>

## Overview

A rug pull takes seconds. Noticing it, opening your wallet and getting out takes minutes, and you may be asleep, on a flight or out of data. Price alerts only tell you. Trading bots need your keys.

Coinvac acts for you, and the only place it can ever send your tokens is your own wallet.

- **Guards.** You choose a token you hold, what counts as danger (liquidity pulled, a top holder dumping, a price drop or swing) and a safe wallet. You sign once with Mobile Wallet Adapter.
- **Relays.** Any Android phone can switch on Relay mode and watch every guard on the network with CoinGecko data. A cloud relay keeps watching when every phone is off.
- **Five minutes to say stop.** When danger hits, the guard arms and you get a push alert and an SMS. If you do nothing, a relay moves the tokens.
- **The program enforces the exit.** The Solana program only lets the guarded tokens go to the guard's safe wallet. A relay can trigger the move, but it can never choose where the tokens go.
- **Works without internet.** One signed SMS to a relay can stop a rescue, turn a guard off, or ask for a CoinGecko report on any token.

**Who it is for:** anyone holding long-tail Solana tokens, such as memecoins and new launches, who can't watch a chart all day. Install it, guard what you hold, and get on with your week.

<p align="center">
  <img src="docs/images/rescue.gif" alt="A real rescue on devnet: the guard shows MOVED, a push says funds moved to safety, and the guard shows the safe wallet" width="300">
</p>

## Inside the app

| Board | Set a guard | Ask over SMS, no internet | Rescued |
|---|---|---|---|
| <img src="docs/images/board.jpg" alt="Board with a BONK guard watching" width="200"> | <img src="docs/images/new-guard.jpg" alt="New guard: token, CoinGecko signal, danger trigger" width="200"> | <img src="docs/images/sms-report.jpg" alt="ASK BONK sent by SMS and the CoinGecko report that came back" width="200"> | <img src="docs/images/rescued.jpg" alt="Guard moved to the safe wallet, with the push notification" width="200"> |
| **Relay mode** | **Fixed route** | **Danger by SMS** | **Ask tab** |
| <img src="docs/images/relay.jpg" alt="Relay mode watching, cloud relay watching 24/7" width="200"> | <img src="docs/images/guard.jpg" alt="Guard route: this wallet to the safe wallet only" width="200"> | <img src="docs/images/danger-sms.jpg" alt="SMS alert: moving your funds in 5 min, reply STOP" width="200"> | <img src="docs/images/ask.jpg" alt="Ask tab: BONK price chart and rug risk from CoinGecko" width="200"> |

All screens are from the release APK on a Realme Android phone with Phantom on Solana devnet.

## Try it in five minutes

Works on any Android 8+ phone in any country. You need no account and no real money: everything runs on Solana devnet.

1. **Install a wallet.** Install [Phantom](https://phantom.com/download). In Phantom: Settings → Developer settings → turn on **Testnet mode** and pick **Solana Devnet**.
2. **Install Coinvac.** Download [`Coinvac-1.0.0.apk`](https://github.com/theyuvan/coingecko/releases/latest/download/Coinvac-1.0.0.apk) on the phone and open it.
   - If Android asks, allow your browser or file manager to **install unknown apps**.
   - If Play Protect warns about an unknown developer, tap **More details → Install anyway**. The APK is signed with our release key; it is just not from the Play Store.
3. **Connect.** Open Coinvac and tap **Continue**. Phantom opens through Mobile Wallet Adapter. Approve the connection.
   - Phantom shows a red "app identity could not be verified" banner. That is expected for a sideloaded APK that is not in a store.
4. **Get test funds.** Tap **Test funds** on the Board. The app sends you 0.05 devnet SOL for fees and 10 demo USDC tokens to guard.
5. **Set a guard.** Tap **New guard**:
   - Token to protect: the 10 demo tokens.
   - Watch on CoinGecko: **BONK** (devnet tokens have no market, so a mainnet token stands in as the signal).
   - What counts as danger: **Price swing → 0.1% → 15 min**. It is a tiny threshold, so it fires within a few minutes.
   - Safe wallet: any other wallet address you control.
   - Tap **Sign with wallet** and approve in Phantom. The guard is now live on-chain.
6. **Watch it work.** Within a few minutes the guard arms. You get a push alert ("Coinvac: danger detected") and five minutes to tap **STOP**. Leave it, and a relay moves the tokens to your safe wallet. The guard page links to every transaction on Solana Explorer.
7. **Close the guard** to get its rent back (Phantom asks you to approve).

Optional, offline features (need a SIM):

- **Ask by SMS.** Open the Ask tab once while online, so the app caches the relay numbers. Then, with mobile data off, text `? BONK` (or `ASK BONK`) to a relay number. A CoinGecko report comes back by SMS.
- **Become a relay.** Relay tab → pick your country (about 200 country codes; the app starts from your phone's region), enter your number → **Save and publish** → allow SMS permission → turn Relay mode on. Your number is published on-chain with your relay, so guard owners can text it.

<details>
<summary><b>Phone setup notes, for any country and any Android brand</b></summary>

- **SMS permission is blocked for sideloaded apps (Android 13+).** If "App was denied access" appears: Settings → Apps → Coinvac → ⋮ (top right) → **Allow restricted settings**, then grant SMS. On some brands this lives under App info → Permissions.
- **Turn off RCS chats for relay numbers.** Google Messages and some Samsung Messages versions send chats over RCS (internet), and Android never passes RCS messages to apps. Commands must arrive as plain SMS: Messages settings → RCS chats → off.
- **Battery optimisation.** Relay mode runs as a foreground service. On Xiaomi, Realme, Oppo, Vivo, Huawei and Samsung, set Coinvac's battery use to **Unrestricted** so the phone doesn't stop it. The Relay tab shows whether this is on.
- **Phone numbers** are stored in international (E.164) format, for example `+44 7700 900123` or `+91 98xxxxxx27`. Pick the country in the picker and type the local number without the leading 0.
- **SMS costs.** Commands and replies are normal SMS, charged by your carrier; texting a relay in another country is an international SMS. Every command fits in one SMS (plain GSM-7 text).
- **No SIM?** Everything except SMS works over Wi-Fi: guards, push alerts, STOP, the kill switch and Relay mode (which then takes commands over the internet only).
- **Push alerts** need Google Play services. Allow notifications when the app asks.

</details>

## How it works

```mermaid
sequenceDiagram
  autonumber
  participant U as You (Coinvac + Phantom)
  participant P as Coinvac program (devnet)
  participant R as Relays (phones + cloud)
  participant G as CoinGecko API (via proxy)
  U->>P: create_guard, signed through Mobile Wallet Adapter
  Note over P: guard PDA becomes the SPL delegate<br/>for the guarded amount only
  loop every 15-30 s
    R->>G: price, liquidity, top holders, liquidity events
    R->>R: check each guard's trigger
  end
  R-->>U: push + SMS: "danger detected, reply STOP within 5 min"
  alt you tap STOP or text STOP
    U->>R: phone-key-signed STOP (internet or SMS)
    R->>R: rescue cancelled
  else no reply in 5 minutes
    R->>P: rescue (signed by a registered relay)
    P->>P: refuses any destination but the safe wallet
    P-->>U: tokens in your safe wallet
  end
  U->>P: close_guard (MWA), rent comes back
```

```mermaid
flowchart LR
  subgraph Phone["Android phone"]
    A["Coinvac app<br/>Expo + React Native"]
    K["Phone key<br/>(can only cancel)"]
    S["Native SMS module<br/>Kotlin, headless task"]
    W["Phantom<br/>Mobile Wallet Adapter"]
  end
  subgraph CF["Cloudflare Worker (proxy)"]
    X["/cg/* CoinGecko<br/>key held here, 20 s cache"]
    RPC["/rpc devnet RPC"]
    CR["Cloud relay<br/>Durable Object, every 30 s"]
    PN["Push, STOP, faucet"]
  end
  CG["CoinGecko API"]
  SOL["Coinvac program<br/>Solana devnet"]
  A -- "sign" --> W
  A --> X --> CG
  A --> RPC --> SOL
  S -- "signed SMS" --- OtherRelays["Relay phones"]
  CR --> X
  CR -- "rescue" --> SOL
  OtherRelays -- "rescue" --> SOL
  PN -- "push alerts" --> A
```

## How CoinGecko API is used

CoinGecko data decides when to move someone's money, so it sits at the centre of the product: it fires every rescue, powers guard setup and the Ask reports, and prices the portfolio. The app never holds an API key. Every call goes through our Cloudflare Worker ([backend/proxy](backend/proxy/src/index.ts)), which holds the key as a secret, allows only the paths below and caches each answer at the edge for 20 seconds, so many relays watching the same token cost one upstream call. Solana's network id is `solana`.

| What it powers | Endpoint |
| --- | --- |
| Price, liquidity and top pool for every guard, on every relay round | `/onchain/networks/solana/tokens/{address}?include=top_pools` |
| **Liquidity pulled** trigger | `/onchain/networks/solana/pools/{pool}/liquidity_events?kind=remove`, plus the reserve drop from the token endpoint |
| **Top holder dump** trigger | `/onchain/networks/solana/tokens/{address}/top_holders`, compared between rounds |
| **Price drop / price swing** triggers | the token price, tracked over the guard's window |
| Guard setup warnings and the Ask tab's rug-risk score | `/onchain/networks/solana/tokens/{address}/info` (mint and freeze authority, top-10 holder share, honeypot flags) |
| 24h change in reports and alerts | `/onchain/simple/networks/solana/token_price/{addresses}?include_24hr_price_change=true` |
| Chart on the Ask tab and guard page | `/onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}` |
| Fiat values in alerts and the portfolio | `/simple/price` |
| A ticker typed into an SMS (`? BONK`) | `/onchain/search/pools?network=solana` |

**Attribution.** Every screen that shows CoinGecko data has a "Data provided by CoinGecko" line under the data, linked to coingecko.com, following the [attribution guide](https://brand.coingecko.com/resources/attribution-guide). Every push alert and SMS report ends with "Data: CoinGecko".

## How Solana Mobile is used

Coinvac only makes sense on a phone: it reaches you by push and SMS, receives SMS commands with no internet, and turns spare Android phones into relays.

- **Scaffolded from the official template:** `npx solana-mobile@latest create -t expo-web3js-minimal` (Expo, React Native, `@wallet-ui/react-native-web3js`).
- **Mobile Wallet Adapter** connects the wallet and signs every owner action: `create_guard`, `cancel_guard` (turn off with wallet) and `close_guard`. The app authorizes, builds the transaction with a fresh blockhash inside the same wallet session, has the wallet sign it, then sends and confirms it itself ([frontend/lib/tx.ts](frontend/lib/tx.ts)). Tested end to end with Phantom on devnet.
- **Anchor program** ([lib.rs](backend/program/programs/failsafe/src/lib.rs)), program id `4k7JLo3yCZmDFTFZu4pcW7XNZipMeYbCmo1vUQQ36g8Q` on devnet:
  - `create_guard` makes the guard PDA the SPL delegate for the guarded amount, in the same instruction.
  - `rescue` can only pay a token account owned by the guard's `safe_wallet`, and only a registered relay can call it.
  - `cancel_guard_by_phone` verifies an Ed25519 signature by the guard's phone key, so a single SMS can turn a guard off with no wallet and no internet.
  - `register_relay` / `update_relay` publish each relay and its SMS number on-chain.
- **Phone key.** An Ed25519 key kept on the device. It can stop a rescue or turn a guard off, and nothing else. Losing it costs nothing.
- **Native Android module** ([frontend/modules/failsafe-sms](frontend/modules/failsafe-sms)), in Kotlin: sends and receives SMS, wakes the app in a headless task when a command arrives, and runs Relay mode as a foreground service.
- **Relays sign everything.** Each relay signs its rescues and every SMS it sends, and the app marks unsigned or wrongly signed texts as unverified.

## Security model

| Threat | Why it fails |
| --- | --- |
| A relay tries to steal the tokens | `rescue` only pays a token account owned by `guard.safe_wallet` (program test: "refuses a rescue to any wallet but the safe wallet") |
| An unregistered key fires a rescue | the relay PDA must exist for the signer ("refuses a rescue from an unregistered key") |
| A spoofed SMS turns a guard off | the Ed25519 signature by the guard's phone key is checked on-chain ("rejects a phone cancel signed by the wrong key") |
| An old cancel is replayed | the signed message includes the guard's nonce ("an old cancel cannot replay against a new guard at the same address") |
| Someone else cancels with a wallet | only the owner can ("only the owner can cancel with a wallet") |
| The CoinGecko key leaks from the APK | the key is never in the app or the repo: only in the Worker's secrets. A pre-commit hook ([.githooks](.githooks)) blocks commits that contain one |
| Every relay phone is off | the cloud relay runs every 30 seconds, and any registered relay can rescue any guard |

## Run it yourself

Requirements: Node 20+. For the program: Rust, Solana CLI 1.18+ and Anchor 0.30.1 (Linux, macOS or WSL), or push to GitHub and let [the CI workflow](.github/workflows/program.yml) build and test it.

```bash
git clone https://github.com/theyuvan/coingecko.git && cd coingecko
npm install
git config core.hooksPath .githooks                         # refuses commits containing keys
cp .env.example .env
cp backend/proxy/.dev.vars.example backend/proxy/.dev.vars  # put your CoinGecko key here (gitignored)
npm run proxy:dev                                           # proxy on http://127.0.0.1:8787
npm run smoke                                               # live CoinGecko + devnet check through the proxy
npm test                                                    # core unit tests (17)
```

### Deploy the program (devnet)

```bash
cd backend/program
anchor build
anchor test                                   # 15 tests on a local validator
anchor deploy --provider.cluster devnet
```

If you deploy under a new program id, run `anchor keys sync` and set `PROGRAM_ID` in `.env` (or update [backend/core/src/program.ts](backend/core/src/program.ts)).

### Deploy the proxy and the cloud relay

```bash
cd backend/proxy
npx wrangler login
npx wrangler secret put CG_API_KEY            # CoinGecko API key
npx wrangler secret put RPC_URL               # keyed devnet RPC, e.g. Helius free tier
npx wrangler secret put FAUCET_SECRET_KEY     # from `npm run admin -- faucet-setup`
npx wrangler secret put DEMO_MINT
npx wrangler secret put RELAY_SECRET_KEY      # a funded, registered relay key for the cloud relay
npx wrangler kv namespace create PUSH_KV      # then set its id in wrangler.toml
npx wrangler deploy
```

The cloud relay is the same relay engine as the phones, running in a Durable Object ([relay-do.ts](backend/proxy/src/relay-do.ts)): an alarm runs a round every 30 seconds and a cron re-arms it every minute. Check it at `GET /relay/status`. It has no SIM, so it alerts by push and takes STOP over the internet.

### Bring up the network

```bash
npm run admin -- init            # open relay registry (needs devnet SOL in keys/admin.json)
npm run admin -- faucet-setup    # faucet wallet + demo mint, written to backend/proxy/.dev.vars
npm run relay                    # a Node relay on your PC: registers on-chain, then watches guards
npm run admin -- status
```

### Build the APK

```bash
cd frontend
npx expo prebuild -p android
cd android
EXPO_PUBLIC_PROXY_URL=https://<your-worker>.workers.dev NODE_ENV=production \
  ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a,x86_64
```

On Windows, build from a short folder such as `C:\f` to avoid path-length errors. Release signing reads the keystore from `-P` properties; keep the keystore outside git.

### Test without a phone

The CLI plays the app: a local keypair stands in for the wallet, and it simulates the SMS phone and Relay mode.

```bash
npm run proxy:dev           # terminal 1
npm run cli -- e2e          # terminal 2: scripted end-to-end run with latency metrics
```

The run checks CoinGecko health, Ask, test funds, relay registration, guard creation, a rescue to a thief's wallet being refused on-chain, a real CoinGecko-triggered rescue landing in the safe wallet, the SMS kill switch, and closing the guards.

## SMS protocol

Every command fits in one plain SMS ([backend/core/src/sms.ts](backend/core/src/sms.ts)).

| Text | What it does |
| --- | --- |
| `? BONK` or `ASK BONK` | one-SMS CoinGecko health report for a ticker or mint address |
| `FS1 S <base64>` | stop a pending rescue, signed by the phone key (the app's STOP button sends this) |
| `FS1 C <base64>` | turn the guard off on-chain (the kill switch), signed by the phone key |
| `FS1 R <base64>` | register this number for a guard's alerts |
| `STOP` | stop, accepted from the number registered for the alert |

Relay replies end with `~<signature>`, the relay key's Ed25519 signature over the text.

## Built during the hackathon

The whole project was built from 9 December 2026: the first commit is the repo setup, the Expo app was scaffolded from the Solana Mobile template on 10 December, and everything since is in the commit history.

## Status and limitations

- **Devnet only.** The program is deployed on devnet and has not been audited.
- **Devnet tokens have no market.** A guard protects a devnet token but watches a mainnet token's CoinGecko data (BONK by default) as its signal. On mainnet the guarded token and the watched token would be the same.
- **A plain `STOP` SMS reaches only the relay it is sent to.** If the cloud relay armed the guard, it has no SIM, and a hand-typed `STOP` to a phone relay gets "no pending rescue". The app's STOP button avoids this: it sends a signed stop over the internet and by SMS to every relay.
- **Phantom shows "identity could not be verified"** because a sideloaded APK has no store listing or Digital Asset Links. Signing still works.
- **One guard per token account**, because SPL tokens have one delegate.
- **Not yet in the Solana dApp Store,** and no Seeker-specific features (SKR, Seeker Genesis Token) yet.

## Tech stack

| Layer | Technologies |
| --- | --- |
| App | Expo SDK 58, React Native, expo-router, TanStack Query, `@wallet-ui/react-native-web3js` (Mobile Wallet Adapter), `@solana/web3.js` |
| Native | Kotlin Expo module: SMS send and receive, headless JS task, foreground relay service |
| Program | Anchor 0.30.1, SPL Token delegate, Ed25519 instruction verification |
| Backend | Cloudflare Workers, Durable Objects, KV, Cron; Firebase Cloud Messaging for push |
| Data | CoinGecko API (on-chain Solana endpoints, simple price) |
| Shared | TypeScript core: program client, CoinGecko client, triggers, SMS protocol, relay engine |

## Repo layout

```
backend/
  program/   Anchor program + tests
  proxy/     Cloudflare Worker: CoinGecko and RPC proxy, cloud relay, push, STOP, faucet
  core/      shared TypeScript: program client, CoinGecko client, triggers, SMS protocol, relay engine
  relay/     Node relay, admin CLI, live smoke test
frontend/    the Android app (Expo), with modules/failsafe-sms (Kotlin)
cli/         terminal stand-in for the app: interactive and scripted end-to-end runs
pitch/       the pitch and demo video sources
docs/images  README images
```

The code still uses the working name Failsafe in places (package names, the program name, the `FS1` SMS prefix).
