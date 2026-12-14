<p align="center">
  <img src="images/logo.svg" alt="Coinvac" width="96">
</p>

<h1 align="center">Coinvac</h1>

<p align="center"><b>Your wallet's emergency exit.</b><br>
Guard a Solana token you hold. If it rugs, your tokens move to your own safe wallet, even while you sleep or have no internet.</p>

<p align="center">
  <a href="https://github.com/theyuvan/coinvac/releases/latest/download/Coinvac-1.0.0.apk"><b>Download the APK</b></a> ·
  <a href="https://github.com/theyuvan/coinvac/releases/download/v1.0.0/coinvac-demo.mp4">Demo video (3 min)</a> ·
  <a href="../README.md">README and setup</a>
</p>

<p align="center">
  <img src="images/cover.jpg" alt="Coinvac: your wallet's emergency exit" width="100%">
</p>

---

## The pitch

> **A rug pull takes seconds. Noticing it, opening your wallet and getting out takes minutes, and maybe you're asleep or offline.**
>
> **Coinvac is your wallet's emergency exit.** You set a guard on a Solana token you hold. Relays watch it around the clock with CoinGecko data: liquidity, price and top holders. When danger hits, you get a push alert and five minutes to say stop. Then a relay moves your tokens to your own safe wallet, and the Solana program makes any other destination impossible.
>
> **Alerts only warn you. Trading bots need your keys. Coinvac acts for you, even offline, and can only ever send funds to you.**

| | |
| --- | --- |
| **Problem** | Rugs on long-tail tokens finish before a human can react, and today's tools either just warn you or need your private key. |
| **Solution** | Guards that act on live CoinGecko data and can only move your tokens to your own safe wallet. |
| **Why it's safe** | The on-chain program fixes the destination. Relays can trigger a rescue but never redirect it. |
| **Why mobile** | Push and SMS reach you anywhere, signed SMS works with no internet, and any Android phone can be a relay. |
| **Who it's for** | Anyone holding memecoins and new launches who can't watch a chart all day. |

<details>
<summary><b>The 60-second pitch script</b></summary>

1. A rug pull takes seconds.
2. Noticing it, opening your wallet and getting out takes minutes.
3. And maybe you're asleep. Or offline.
4. This is Coinvac. Your wallet's emergency exit.
5. You set a guard on a token you hold.
6. Relays watch it around the clock with CoinGecko data: liquidity, price and top holders.
7. When danger hits, the guard arms. You get a push alert, and five minutes to say stop.
8. Then a relay moves your tokens to your own safe wallet.
9. The Solana program makes any other destination impossible.
10. No internet? One signed SMS reaches a relay. Ask for a report, or kill a guard.
11. CoinGecko's on-chain data is the early warning: pools, liquidity events and holders.
12. Built for Solana Mobile: wallet signing through Mobile Wallet Adapter, and any Android phone can be a relay.
13. Alerts only warn you. Trading bots need your keys.
14. Coinvac acts for you, even offline, and can only ever send funds to you.
15. Coinvac. Your wallet's emergency exit.

</details>

---

## Contents

1. [The problem](#1-the-problem)
2. [The idea](#2-the-idea)
3. [How a rescue happens](#3-how-a-rescue-happens)
4. [What counts as danger](#4-what-counts-as-danger)
5. [Why your funds stay safe](#5-why-your-funds-stay-safe)
6. [Relays: phones that watch for everyone](#6-relays-phones-that-watch-for-everyone)
7. [Working without internet](#7-working-without-internet)
8. [The role of CoinGecko](#8-the-role-of-coingecko)
9. [The role of Solana Mobile](#9-the-role-of-solana-mobile)
10. [Architecture](#10-architecture)
11. [Try it](#11-try-it)
12. [Where it is today and what comes next](#12-where-it-is-today-and-what-comes-next)

---

## 1. The problem

A rug pull takes seconds. Noticing it, unlocking your phone, opening your wallet and selling takes minutes, and you may be asleep, on a flight or out of mobile data when it happens.

The tools people use today don't close that gap:

| Tool | What it does | What it can't do |
| --- | --- | --- |
| Price alerts | Tell you something happened | Act for you |
| Trading bots | Act for you | They need your private key, and can send your tokens anywhere |
| Watching the chart | Works while you watch | You have to sleep |

Holders of long-tail Solana tokens, such as memecoins and new launches, feel this most: thin liquidity, concentrated holders, and moves that finish before anyone can react.

## 2. The idea

Coinvac **acts for you, and the only place it can ever send your tokens is your own wallet.**

You set a **guard** on a token you hold. A guard is three choices, signed once with your wallet:

1. **What to protect:** a token in your wallet, and how much of it (100%, 50% or 25%).
2. **What counts as danger:** liquidity pulled, a top holder dumping, a price drop or a price swing, over a time window you choose.
3. **Where to escape to:** a safe wallet you control, such as a cold wallet or a second account.

From then on, a network of **relays** (Android phones running Coinvac, plus an always-on cloud relay) watches your token with live CoinGecko data. If danger hits, you get a warning and five minutes to say stop. If you don't, a relay moves your tokens to your safe wallet.

<p align="center">
  <img src="images/board.jpg" alt="Board with a BONK guard watching" width="200">
  &nbsp;
  <img src="images/new-guard.jpg" alt="New guard: token, CoinGecko signal, danger trigger" width="200">
</p>

## 3. How a rescue happens

```mermaid
sequenceDiagram
  autonumber
  participant U as You (Coinvac + wallet)
  participant P as Coinvac program (Solana)
  participant R as Relays (phones + cloud)
  participant G as CoinGecko API
  U->>P: create_guard, signed with Mobile Wallet Adapter
  Note over P: the guard may move only the guarded amount,<br/>and only to your safe wallet
  loop every 15-30 seconds
    R->>G: price, liquidity, top holders, liquidity events
    R->>R: check each guard's trigger
  end
  R-->>U: push alert + SMS: "danger detected, reply STOP within 5 min"
  alt you tap STOP or text STOP
    U->>R: signed STOP (internet or SMS)
    R->>R: rescue cancelled
  else no reply in 5 minutes
    R->>P: rescue
    P->>P: refuses any destination except your safe wallet
    P-->>U: tokens arrive in your safe wallet
  end
```

Step by step:

1. **Watching.** Every 15–30 seconds each relay reads the guarded token's price, liquidity, top pool and top holders from CoinGecko and checks it against every guard's rule.
2. **Armed.** When a rule is broken, the guard arms. You get a push notification ("Coinvac: danger detected") and an SMS that says exactly what happened, for example *"Bonk price down 32% ($0.000019 → $0.000013). Moving your funds to your safe wallet in 5 min. Reply STOP to cancel. Data: CoinGecko"*.
3. **Your five minutes.** Tap **STOP** in the app or reply **STOP** by SMS, and the rescue is cancelled. A false alarm costs you nothing.
4. **Rescued.** If you stay silent, a relay sends the `rescue` transaction. The tokens land in your safe wallet, and the guard page links to the transaction on Solana Explorer.
5. **Close.** Close the guard to get its small rent deposit back.

<p align="center">
  <img src="images/danger-sms.jpg" alt="SMS alert: moving your funds in 5 min, reply STOP" width="200">
  &nbsp;
  <img src="images/rescued.jpg" alt="Guard moved to the safe wallet, with the push notification" width="200">
</p>

## 4. What counts as danger

Each guard has one trigger, a threshold and a time window (15 minutes, 1 hour, 6 hours or 24 hours).

| Trigger | Fires when | Presets | CoinGecko data behind it |
| --- | --- | --- | --- |
| **Liquidity pull** | The pool's reserve falls from its peak in the window, or remove-liquidity events appear | 30%, **50%**, 80% | Token reserve with its top pool, plus the pool's `liquidity_events` |
| **Holder dump** | A top holder's share of supply drops between rounds | 10%, **20%**, 40% | `top_holders` for the token |
| **Price drop** | Price falls from the window's high | 20%, **30%**, 50% | Token price, tracked over the window |
| **Price swing** | Price moves that far in either direction | **25%**, 40%, 60% (and 0.1% / 0.5% for quick tests) | Token price, tracked over the window |

Defaults are in bold. When you set up a guard, Coinvac also reads the token's safety profile from CoinGecko (mint and freeze authority, top-10 holder share, honeypot flags) and warns you before you sign.

## 5. Why your funds stay safe

Coinvac never holds your private key, and no relay ever chooses where your tokens go. The rules are enforced on-chain by the Coinvac program, not by trust.

- **Limited permission.** When you create a guard, the guard's program account becomes the SPL token *delegate* for the guarded amount only. It cannot touch anything else in your wallet.
- **Fixed destination.** `rescue` can only pay a token account owned by the guard's `safe_wallet`. A relay can trigger a rescue, but it cannot redirect it.
- **Registered relays only.** Only a relay registered on-chain can call `rescue`.
- **You can always turn it off.** With your wallet (`cancel_guard`), or with a single signed SMS (`cancel_guard_by_phone`), whose Ed25519 signature the program checks on-chain.

| If someone tries to… | It fails because… |
| --- | --- |
| Use a relay to steal the tokens | the program refuses any destination except the safe wallet |
| Fire a rescue from an unknown key | the signer must be a registered relay |
| Fake an SMS to turn a guard off | the phone key's signature is verified on-chain |
| Replay an old cancel message | the signed message includes the guard's nonce |
| Cancel someone else's guard | only the owner's wallet or phone key can cancel |
| Pull the CoinGecko key out of the APK | the key is not in the app; it lives only in the server's secrets |

The **phone key** is an Ed25519 key kept on your device. It can stop a rescue or turn a guard off, and nothing else, so losing it costs nothing.

All of this is covered by 15 program tests, including *"refuses a rescue to any wallet but the safe wallet"*.

## 6. Relays: phones that watch for everyone

A relay is any Android phone with Coinvac and **Relay mode** switched on. It runs as a foreground service, watches every guard on the network, sends warnings and submits rescues.

- **Anyone can be a relay.** Turn on Relay mode, pick your country and number, and your relay and its SMS number are published on-chain so guard owners can text it.
- **Any relay can rescue any guard.** One relay is enough; more relays mean more coverage.
- **The cloud relay never sleeps.** The same relay engine runs in a Cloudflare Durable Object every 30 seconds, so guards stay watched when every phone is off.
- **Relays sign everything.** Each rescue and each SMS a relay sends is signed with its key, and the app marks unsigned or wrongly signed texts as unverified.

## 7. Working without internet

Coinvac is built for the moments you are offline. Every command fits in one plain SMS.

| You text a relay | What happens |
| --- | --- |
| `? BONK` or `ASK BONK` | A one-SMS CoinGecko report comes back: price, 24h change, liquidity and rug risk |
| `STOP` | Cancels the pending rescue it warned you about |
| *(the app's STOP button)* | Sends a phone-key-signed stop over the internet **and** by SMS to every relay |
| *(the app's kill switch)* | Sends a signed SMS that turns the guard off on-chain, with no wallet and no internet |

Without a SIM, everything except SMS still works over Wi-Fi: guards, push alerts, STOP, the kill switch and Relay mode.

## 8. The role of CoinGecko

CoinGecko data decides when to move someone's money, so it sits at the centre of Coinvac. It fires every rescue, powers guard setup and the Ask reports, and prices the portfolio.

| What it powers | Endpoint |
| --- | --- |
| Price, liquidity and top pool for every guard, every round | `/onchain/networks/solana/tokens/{address}?include=top_pools` |
| Liquidity pull trigger | `/onchain/networks/solana/pools/{pool}/liquidity_events?kind=remove` |
| Holder dump trigger | `/onchain/networks/solana/tokens/{address}/top_holders` |
| Setup warnings and rug-risk score | `/onchain/networks/solana/tokens/{address}/info` |
| 24h change in alerts and reports | `/onchain/simple/networks/solana/token_price/{addresses}` |
| Charts on the Ask tab and guard page | `/onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}` |
| Fiat values in alerts and the portfolio | `/simple/price` |
| A ticker typed into an SMS | `/onchain/search/pools?network=solana` |

**The key never ships in the app.** Every call goes through a Cloudflare Worker that holds the API key as a secret, allows only these paths, and caches each answer at the edge for 20 seconds, so many relays watching the same token cost one upstream call.

**Attribution.** Every screen that shows CoinGecko data carries "Data provided by CoinGecko", linked to coingecko.com, and every push alert and SMS report ends with "Data: CoinGecko".

## 9. The role of Solana Mobile

Coinvac only makes sense on a phone: it reaches you by push and SMS, takes commands with no internet, and turns spare Android phones into relays.

- **Mobile Wallet Adapter** connects your wallet (Phantom and others) and signs every owner action: `create_guard`, `cancel_guard` and `close_guard`. The app builds each transaction inside the wallet session, the wallet signs it, and the app sends and confirms it.
- **Built from the official template:** `npx solana-mobile@latest create -t expo-web3js-minimal`.
- **Native Android module** in Kotlin sends and receives SMS, wakes the app when a command arrives, and keeps Relay mode running as a foreground service.

**On-chain program** (Anchor, devnet: `4k7JLo3yCZmDFTFZu4pcW7XNZipMeYbCmo1vUQQ36g8Q`):

| Instruction | Who calls it | What it does |
| --- | --- | --- |
| `create_guard` | Owner, via MWA | Creates the guard and sets it as delegate for the guarded amount |
| `rescue` | A registered relay | Moves the guarded tokens to the safe wallet, and nowhere else |
| `cancel_guard` | Owner, via MWA | Turns the guard off |
| `cancel_guard_by_phone` | Anyone holding a phone-key signature | Turns the guard off from a signed SMS |
| `close_guard` | Owner, via MWA | Closes the guard and returns its rent |
| `register_relay` / `update_relay` | A relay | Publishes the relay and its SMS number on-chain |

## 10. Architecture

```mermaid
flowchart LR
  subgraph Phone["Android phone"]
    A["Coinvac app<br/>Expo + React Native"]
    K["Phone key<br/>(can only cancel)"]
    S["Native SMS module<br/>Kotlin"]
    W["Wallet<br/>Mobile Wallet Adapter"]
  end
  subgraph CF["Cloudflare Worker"]
    X["CoinGecko proxy<br/>key held here, 20 s cache"]
    RPC["Solana RPC proxy"]
    CR["Cloud relay<br/>Durable Object, every 30 s"]
    PN["Push, STOP, test faucet"]
  end
  CG["CoinGecko API"]
  SOL["Coinvac program<br/>Solana"]
  A -- "sign" --> W
  A --> X --> CG
  A --> RPC --> SOL
  S -- "signed SMS" --- OtherRelays["Relay phones"]
  CR --> X
  CR -- "rescue" --> SOL
  OtherRelays -- "rescue" --> SOL
  PN -- "push alerts" --> A
```

| Layer | Technologies |
| --- | --- |
| App | Expo, React Native, expo-router, TanStack Query, Mobile Wallet Adapter, `@solana/web3.js` |
| Native | Kotlin Expo module: SMS send and receive, headless task, foreground relay service |
| Program | Anchor, SPL Token delegate, Ed25519 signature verification |
| Backend | Cloudflare Workers, Durable Objects, KV, Cron; Firebase Cloud Messaging for push |
| Data | CoinGecko API (on-chain Solana endpoints, simple price) |
| Shared | TypeScript core: program client, CoinGecko client, triggers, SMS protocol, relay engine |

## 11. Try it

Everything runs on Solana devnet: no account and no real money needed, on any Android 8+ phone.

1. Install [Phantom](https://phantom.com/download) and turn on **Testnet mode → Solana Devnet**.
2. Install [`Coinvac-1.0.0.apk`](https://github.com/theyuvan/coinvac/releases/latest/download/Coinvac-1.0.0.apk) and tap **Continue** to connect.
3. Tap **Test funds** for devnet SOL and 10 demo tokens.
4. Tap **New guard**: pick the demo tokens, watch **BONK** on CoinGecko, choose **Price swing → 0.1% → 15 min**, enter a safe wallet and sign.
5. Within a few minutes the guard arms, you get a push alert, and if you don't tap STOP, the tokens arrive in your safe wallet.

The [README](../README.md#try-it-in-five-minutes) has the full walkthrough and phone setup notes for any country and Android brand.

## 12. Where it is today and what comes next

**Today**

- A working Android app, on-chain program, phone relays and an always-on cloud relay, tested end to end with Phantom on Solana devnet.
- Devnet tokens have no market, so a guard protects a devnet token while watching a mainnet token's CoinGecko data (BONK by default). On mainnet, the guarded token and the watched token are the same.

**Next**

- Mainnet launch after a security audit of the program.
- Solana dApp Store listing.
- Seeker features: Seeker Connect for one-tap sign-in, and Seeker Genesis Token badges for trusted relays.
- More triggers, such as combined rules ("liquidity pull **and** price drop").
- Rewards for relays that perform rescues.

---

<p align="center"><b>Coinvac</b>: rugs happen in seconds. Your exit should too.<br>
<sub>Data provided by <a href="https://www.coingecko.com">CoinGecko</a></sub></p>
