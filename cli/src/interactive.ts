/** Interactive "app" in the terminal: you type what the user would tap. */
import { confirm, input, number, select } from "@inquirer/prompts";
import { PublicKey } from "@solana/web3.js";
import { explainError, type GuardAccount } from "@failsafe/core";
import { App, BONK, GuardStatus, STATE, TriggerKind, explorerTx, short } from "./app";

const KIND_LABEL: Record<number, string> = {
  [TriggerKind.LiquidityPull]: "Liquidity pulled",
  [TriggerKind.HolderDump]: "Top holder dump",
  [TriggerKind.PriceDrop]: "Price drop",
  [TriggerKind.PriceMove]: "Price move either way (test guard)",
};

export async function runInteractive(app: App) {
  const log = app.log;
  log(`\nFailsafe CLI — the app, in a terminal. Data: CoinGecko`);
  log(`wallet ${app.wallet.publicKey.toBase58()}  (stands in for the MWA wallet)`);
  log(`safe   ${app.safe.publicKey.toBase58()}`);
  log(`phone  ${app.phone.publicKey.toBase58()}  (can only cancel)`);
  log(`proxy  ${app.proxy}   program ${app.programId.toBase58()}`);

  for (;;) {
    const action = await select({
      message: "What do you want to do?",
      pageSize: 16,
      choices: [
        { name: "Status (proxy, program, balances)", value: "status" },
        { name: "Ask: token health report", value: "ask" },
        { name: "Inspect token before guarding (warnings)", value: "inspect" },
        { name: "Get test funds", value: "funds" },
        { name: "Create a guard", value: "create" },
        { name: "My guards", value: "list" },
        { name: `Relay mode ${app.relay ? "OFF" : "ON"} (this device relays)`, value: "relay" },
        { name: "Text the relay (type any SMS: '? BONK', STOP …)", value: "sms" },
        { name: "Kill switch: SMS from airplane mode", value: "kill" },
        { name: "Kill switch: over internet (proxy)", value: "killnet" },
        { name: "Cancel a guard with the wallet", value: "cancel" },
        { name: "Close a guard", value: "close" },
        { name: "Phone inbox (SMS received)", value: "inbox" },
        { name: "Metrics", value: "metrics" },
        { name: "Quit", value: "quit" },
      ],
    });
    try {
      if (action === "quit") break;
      await actions[action](app);
    } catch (e) {
      log(`  ✘ ${explainError(e)}`);
    }
  }
  app.stopRelay();
  log("\n" + app.metrics.report());
  log(`\nmetrics saved to ${app.metrics.save(STATE)}`);
}

const actions: Record<string, (app: App) => Promise<void>> = {
  async status(app) {
    const h = await app.health();
    app.log(`  proxy ${ok(h.proxy)}  CoinGecko ${ok(h.coingecko)}  program ${h.programDeployed ? "deployed" : "NOT deployed"}`);
    app.log(`  registry ${h.registry ? `open=${h.registry.openRegistry} relays=${h.registry.relayCount} guards=${h.registry.guardCount}` : "not initialized"}`);
    app.log(`  wallet ${h.walletSol} SOL   relay key ${h.relaySol} SOL   relay mode ${app.relay ? "ON" : "OFF"}`);
    for (const t of await app.tokenBalances().catch(() => []))
      app.log(`  token ${short(t.mint)}: ${t.ui}${t.delegate ? `  (delegated to ${short(t.delegate)})` : ""}`);
  },

  async ask(app) {
    const q = await input({ message: "Token symbol or mint address", default: "BONK" });
    const r = await app.ask(q);
    app.log(r ? `  📱 ${r.text}` : "  not found");
  },

  async inspect(app) {
    const q = await input({ message: "Token symbol or mint address", default: "BONK" });
    const i = await app.inspect(q);
    if (!i) return app.log("  not found");
    app.log(`  ${i.token.name} (${i.token.symbol}) ${i.address}`);
    app.log(`  price $${i.token.priceUsd}  liquidity $${Math.round(i.token.reserveUsd ?? 0)}  top pool ${i.token.topPool}`);
    app.log(`  mint authority ${i.info?.mintAuthority}  freeze ${i.info?.freezeAuthority}  top10 ${i.info?.top10Pct}%  holders ${i.info?.holdersCount}`);
    app.log(i.warnings.length ? `  ⚠ ${i.warnings.join("\n  ⚠ ")}` : "  no warnings");
    app.log("  Data: CoinGecko");
  },

  async funds(app) {
    const r = await app.getTestFunds();
    app.log(`  faucet ${r.status}: ${JSON.stringify(r.body)}`);
    if (r.status >= 500 && (await confirm({ message: "Try a public devnet SOL airdrop instead?", default: true }))) {
      app.log(`  airdrop ${await app.airdrop(app.wallet.publicKey, 1)}`);
    }
  },

  async create(app) {
    const tokens = (await app.tokenBalances()).filter((t) => t.amount > 0n);
    if (!tokens.length) return app.log("  no tokens in the wallet: Get test funds first");
    const acc = await select({
      message: "Token account to protect",
      choices: tokens.map((t) => ({ name: `${short(t.mint)}  balance ${t.ui}${t.delegate ? " (has a guard)" : ""}`, value: t })),
    });
    const watch = await input({ message: "Token whose CoinGecko data drives the trigger", default: "BONK" });
    const watchMint = await app.cg.resolve(watch);
    if (!watchMint) return app.log("  token not found");
    const i = await app.inspect(watchMint);
    if (i?.warnings.length) app.log(`  ⚠ ${i.warnings.join("\n  ⚠ ")}`);
    const kind = await select({
      message: "Trigger",
      choices: Object.entries(KIND_LABEL).map(([v, name]) => ({ name, value: Number(v) as TriggerKind })),
    });
    const pct = await number({
      message: kind === TriggerKind.HolderDump ? "Fire when a top holder sells more than % of supply" : "Threshold %",
      default: kind === TriggerKind.PriceMove ? 0.02 : 30,
      step: "any",
      min: 0.01,
      max: 100,
    });
    const mins = await number({ message: "Window (minutes)", default: 10, min: 1 });
    const amountUi = await number({ message: `Amount to protect (max ${acc.ui})`, default: acc.ui, step: "any", min: 0, max: acc.ui });
    const safeIn = await input({ message: "Safe wallet address", default: app.safe.publicKey.toBase58() });
    const { guard, sig } = await app.createGuard({
      tokenAccount: acc.account,
      mint: acc.mint,
      amount: BigInt(Math.round((amountUi ?? acc.ui) * 10 ** acc.decimals)),
      watchMint: new PublicKey(watchMint),
      triggerKind: kind,
      thresholdBps: Math.max(1, Math.round((pct ?? 1) * 100)),
      windowSecs: (mins ?? 10) * 60,
      safeWallet: new PublicKey(safeIn),
    });
    app.log(`  ✔ guard ${guard.toBase58()}\n    ${explorerTx(sig)}`);
    if (app.relay) {
      const g = (await app.guard(guard))!;
      const r = await app.registerPhoneWithRelay(g);
      app.log(`  📱 ${r.verified ? "[signature ok]" : "[UNVERIFIED]"} ${r.text}`);
    } else {
      app.log("  tip: turn Relay mode on so a relay watches it");
    }
  },

  async list(app) {
    const gs = await app.myGuards();
    if (!gs.length) return app.log("  no guards");
    for (const g of gs) app.log(describe(g));
    if (app.relay) for (const g of gs.filter((g) => g.status === GuardStatus.Active)) app.log(`  ${short(g.address)} now: ${app.relay.verdict(g).reason || "no trigger"}`);
  },

  async relay(app) {
    if (app.relay) {
      app.stopRelay();
      return app.log("  relay mode OFF");
    }
    const grace = await number({ message: "Grace period before rescue (seconds; app default 300)", default: 30, min: 5 });
    const poll = await number({ message: "Poll interval (seconds)", default: 10, min: 3 });
    await app.ensureRelayRegistered();
    app.startRelay({
      graceMs: (grace ?? 30) * 1000,
      pollMs: (poll ?? 10) * 1000,
      onEvent: (e) => {
        if (e.type === "armed") app.log(`\n  ⚠ relay armed ${short(e.guard)}: ${e.reason} (rescue in ${Math.round((e.rescueAt - Date.now()) / 1000)}s, text STOP to cancel)`);
        if (e.type === "rescued") app.log(`\n  ✔ rescued ${short(e.guard)} ${explorerTx(e.signature)}`);
        if (e.type === "cancelled") app.log(`\n  ✔ guard ${short(e.guard)} cancelled ${explorerTx(e.signature)}`);
      },
    });
    for (const g of (await app.myGuards()).filter((g) => g.status === GuardStatus.Active)) await app.registerPhoneWithRelay(g);
    app.log("  relay mode ON (alerts arrive in the phone inbox and print here)");
  },

  async sms(app) {
    const body = await input({ message: "SMS to relay", default: "? BONK" });
    const r = await app.textRelay(body);
    app.log(r.reply ? `  📱 ${r.verified ? "[signature ok]" : "[UNVERIFIED]"} ${r.text}` : "  (no reply)");
  },

  async kill(app) {
    const g = await pickGuard(app, true);
    if (!g) return;
    const sms = app.killSwitchSms(g);
    app.log(`  signed offline with the phone key: ${sms}  (${sms.length} chars)`);
    app.metrics.mark("kill switch sent");
    const r = await app.textRelay(sms);
    app.log(`  📱 ${r.verified ? "[signature ok]" : "[UNVERIFIED]"} ${r.text}`);
  },

  async killnet(app) {
    const g = await pickGuard(app, true);
    if (!g) return;
    app.metrics.mark("kill switch sent");
    const r = await app.cancelViaInternet(app.killSwitchSms(g));
    if (r.status === 200) app.metrics.mark("guard cancelled", "via proxy");
    app.log(`  ${r.status}: ${JSON.stringify(r.body)}`);
  },

  async cancel(app) {
    const g = await pickGuard(app, true);
    if (g) app.log(`  ✔ ${explorerTx(await app.cancelWithWallet(g.address))}`);
  },

  async close(app) {
    const g = await pickGuard(app, false);
    if (g) app.log(`  ✔ ${explorerTx(await app.closeGuard(g))}`);
  },

  async inbox(app) {
    if (!app.inbox.length) return app.log("  empty");
    for (const m of app.inbox) app.log(`  ${new Date(m.at).toLocaleTimeString()} ${m.verified ? "[signature ok]" : "[UNVERIFIED]"} ${m.text}`);
  },

  async metrics(app) {
    app.log(app.metrics.report());
  },
};

async function pickGuard(app: App, activeOnly: boolean): Promise<GuardAccount | null> {
  const gs = (await app.myGuards()).filter((g) => !activeOnly || g.status === GuardStatus.Active);
  if (!gs.length) {
    app.log(`  no ${activeOnly ? "active " : ""}guards`);
    return null;
  }
  return select({ message: "Guard", choices: gs.map((g) => ({ name: describe(g), value: g })) });
}

function describe(g: GuardAccount) {
  return `  ${short(g.address)} ${GuardStatus[g.status].padEnd(9)} ${KIND_LABEL[g.triggerKind]} ${g.thresholdBps / 100}% / ${g.windowSecs / 60}m  watch ${short(g.watchMint)} -> safe ${short(g.safeWallet)}`;
}

const ok = (b: boolean) => (b ? "ok" : "DOWN");
export { BONK };
