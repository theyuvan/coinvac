/**
 * Scripted end-to-end run of the whole backend, as the app + a relay would do it:
 *   health -> CoinGecko (Ask, warnings) -> funds -> relay on -> guard A (fires, rescued to safe wallet,
 *   wrong-destination rescue refused) -> guard B (SMS kill switch, rescue refused) -> close -> metrics.
 */
import { Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { explainError, rescueIxs } from "@failsafe/core";
import { App, BONK, GuardStatus, STATE, TriggerKind, explorerTx, short } from "./app";

export interface E2EOptions {
  token: string;
  thresholdBps: number;
  windowSecs: number;
  graceMs: number;
  pollMs: number;
  timeoutMin: number;
}

export const E2E_DEFAULTS: E2EOptions = {
  token: BONK,
  thresholdBps: 2, // 0.02% move either way: fires within minutes on real data
  windowSecs: 600,
  graceMs: 20_000,
  pollMs: 10_000,
  timeoutMin: 15,
};

type Result = { step: string; status: "pass" | "fail" | "skip"; detail?: string };

export async function runE2E(app: App, o: E2EOptions = E2E_DEFAULTS) {
  const results: Result[] = [];
  const log = app.log;
  const step = async (name: string, fn: () => Promise<string | void>, mustPass = true): Promise<boolean> => {
    log(`\n▶ ${name}`);
    try {
      const detail = (await fn()) ?? undefined;
      results.push({ step: name, status: "pass", detail });
      log(`  ✔ ${detail ?? "ok"}`);
      return true;
    } catch (e) {
      const detail = (e as Error).message;
      results.push({ step: name, status: "fail", detail });
      log(`  ✘ ${detail}`);
      if (mustPass) throw new Abort();
      return false;
    }
  };
  const skip = (name: string, why: string) => {
    results.push({ step: name, status: "skip", detail: why });
    log(`\n▷ ${name}: skipped (${why})`);
  };

  try {
    // ---------------------------------------------------------------- 1. health
    let health!: Awaited<ReturnType<App["health"]>>;
    await step("Backend health", async () => {
      health = await app.health();
      if (!health.proxy) throw new Error(`proxy not reachable at ${app.proxy} (run: npm run proxy:dev)`);
      if (!health.coingecko) throw new Error("proxy up but CoinGecko call failed (check CG_API_KEY)");
      return `proxy ok, CoinGecko ok, program ${health.programDeployed ? "deployed" : "NOT deployed"}, registry ${health.registry ? "ready" : "missing"}`;
    });

    // ---------------------------------------------------------------- 2. CoinGecko
    await step("Ask report from CoinGecko", async () => {
      const r = await app.ask(o.token);
      if (!r) throw new Error(`token not found: ${o.token}`);
      return `${r.text}  [${r.text.length} chars]`;
    });
    await step("Guard setup warnings", async () => {
      const i = await app.inspect(o.token);
      if (!i) throw new Error("not found");
      return i.warnings.length ? i.warnings.join("; ") : `no warnings for ${i.token.symbol}`;
    });
    await step(
      "Proxy cache (second identical call)",
      async () => {
        await app.cg.token(o.token);
        await app.cg.token(o.token);
        const hit = app.metrics.counters.get("proxy cache hit") ?? 0;
        if (!hit) throw new Error("no cache hit seen");
        return `${hit} cache hit(s)`;
      },
      false
    );

    // ---------------------------------------------------------------- onchain part
    if (!health.programDeployed) {
      for (const s of ["Test funds", "Relay mode", "Guard A: rescue path", "Guard B: SMS kill switch", "Close guards"])
        skip(s, `program ${app.programId.toBase58()} not deployed on devnet`);
      return finish(app, results);
    }
    if (!health.registry) {
      skip("Onchain flow", "registry not initialized (run: npm run admin -- init)");
      return finish(app, results);
    }

    // ---------------------------------------------------------------- 3. funds
    let account!: { account: PublicKey; mint: PublicKey; amount: bigint; ui: number; decimals: number };
    await step("Test funds (Get test funds button)", async () => {
      let tokens = (await app.tokenBalances()).filter((t) => t.amount > 0n && !t.delegate);
      if (health.walletSol < 0.03 || tokens.length === 0) {
        const r = await app.getTestFunds();
        if (r.status !== 200 && r.status !== 429) {
          if (health.walletSol < 0.03) await app.airdrop(app.wallet.publicKey, 1).catch(() => {});
          throw new Error(`faucet: ${JSON.stringify(r.body)} (run: npm run admin -- faucet-setup, restart proxy)`);
        }
        tokens = (await app.tokenBalances()).filter((t) => t.amount > 0n && !t.delegate);
      }
      if (!tokens.length) throw new Error("no undelegated token balance to guard");
      account = tokens.sort((a, b) => Number(b.amount - a.amount))[0];
      return `wallet ${short(app.wallet.publicKey)} holds ${account.ui} of ${short(account.mint)}`;
    });

    // ---------------------------------------------------------------- 4. relay mode
    await step("Relay mode on this device", async () => {
      await app.ensureRelayRegistered(log);
      app.startRelay({ graceMs: o.graceMs, pollMs: o.pollMs });
      return `relay ${short(app.relayKey.publicKey)} polling every ${o.pollMs / 1000}s, grace ${o.graceMs / 1000}s`;
    });

    // ---------------------------------------------------------------- 5. guard A: rescue
    const amountA = account.amount / 2n;
    let guardA!: PublicKey;
    const safeBefore = await app.safeBalance(account.mint);
    await step("Guard A: create (wallet signs create_guard)", async () => {
      const { guard, sig } = await app.createGuard({
        tokenAccount: account.account,
        mint: account.mint,
        amount: amountA,
        watchMint: new PublicKey(await resolveMint(app, o.token)),
        triggerKind: TriggerKind.PriceMove,
        thresholdBps: o.thresholdBps,
        windowSecs: o.windowSecs,
      });
      guardA = guard;
      return `guard ${short(guard)}: price moves ${o.thresholdBps / 100}% in ${o.windowSecs / 60} min -> ${explorerTx(sig)}`;
    });
    await step("Guard A: register phone number with relay (signed SMS)", async () => {
      const g = (await app.guard(guardA))!;
      const r = await app.registerPhoneWithRelay(g);
      if (!r.verified) throw new Error("relay reply signature invalid");
      return r.text!;
    });
    await step("Ask over SMS", async () => {
      const r = await app.textRelay(`? ${o.token}`);
      if (!r.verified) throw new Error("relay reply signature invalid");
      return r.text!;
    });
    await step("Security: rescue to a thief's wallet is refused onchain", async () => {
      const g = (await app.guard(guardA))!;
      const thief = Keypair.generate().publicKey;
      const thiefAta = getAssociatedTokenAddressSync(account.mint, thief);
      const [, rescue] = rescueIxs(g, app.relayKey.publicKey, 9, app.programId);
      const keys = rescue.keys.map((k, i) => (i === 5 ? { ...k, pubkey: thiefAta } : k));
      try {
        await app.send(
          "tx rescue (thief, must fail)",
          [
            createAssociatedTokenAccountIdempotentInstruction(app.relayKey.publicKey, thiefAta, thief, account.mint),
            new TransactionInstruction({ programId: rescue.programId, keys, data: rescue.data }),
          ],
          app.relayKey
        );
      } catch (e) {
        return `refused: ${errCode(e)}`;
      }
      throw new Error("THIEF RESCUE SUCCEEDED: program is unsafe");
    });
    await step(`Guard A: wait for real CoinGecko trigger + rescue (max ${o.timeoutMin} min)`, async () => {
      const deadline = Date.now() + o.timeoutMin * 60_000;
      let last = "";
      while (Date.now() < deadline) {
        const g = await app.guard(guardA);
        if (g?.status === GuardStatus.Rescued) break;
        const armed = app.metrics.marks.find((m) => m.name === "relay armed");
        const line = armed ? `armed: ${armed.detail}; rescue after grace period` : "watching price…";
        if (line !== last) log(`  … ${line}`);
        last = line;
        await sleep(3000);
      }
      const g = await app.guard(guardA);
      if (g?.status !== GuardStatus.Rescued) throw new Error("trigger did not fire in time (try a lower --threshold)");
      if (!app.metrics.marks.some((m) => m.name === "rescue confirmed")) app.metrics.mark("rescue confirmed", "seen onchain");
      const after = await app.safeBalance(account.mint);
      const moved = after - safeBefore;
      const expected = Number(amountA) / 10 ** account.decimals;
      if (Math.abs(moved - expected) > 1e-9) throw new Error(`safe wallet got ${moved}, expected ${expected}`);
      return `${moved} tokens now in safe wallet ${short(app.safe.publicKey)} (reason code ${g.reasonCode})`;
    });
    await step("Guard A: close (revoke delegate, reclaim rent)", async () => {
      const g = (await app.guard(guardA))!;
      return explorerTx(await app.closeGuard(g));
    });

    // ---------------------------------------------------------------- 6. guard B: kill switch
    let guardB!: PublicKey;
    await step("Guard B: create (will not fire: price drop 90%)", async () => {
      const bal = (await app.tokenBalances()).find((t) => t.account.equals(account.account))!;
      const { guard } = await app.createGuard({
        tokenAccount: account.account,
        mint: account.mint,
        amount: bal.amount,
        watchMint: new PublicKey(await resolveMint(app, o.token)),
        triggerKind: TriggerKind.PriceDrop,
        thresholdBps: 9000,
        windowSecs: 600,
      });
      guardB = guard;
      return `guard ${short(guard)}`;
    });
    await step("Guard B: SMS kill switch from 'airplane mode' (phone key, offline signature)", async () => {
      const g = (await app.guard(guardB))!;
      const sms = app.killSwitchSms(g);
      log(`  SMS (${sms.length} chars, 1 segment): ${sms}`);
      app.metrics.mark("kill switch sent");
      const r = await app.textRelay(sms);
      if (!r.verified) throw new Error("relay reply signature invalid");
      const after = await app.guard(guardB);
      if (after?.status !== GuardStatus.Cancelled) throw new Error(`guard status ${after?.status}, reply: ${r.text}`);
      if (!app.metrics.marks.some((m) => m.name === "guard cancelled")) app.metrics.mark("guard cancelled");
      return r.text!;
    });
    await step("Security: rescue after kill switch is refused onchain", async () => {
      const g = (await app.guard(guardB))!;
      try {
        await app.send("tx rescue (cancelled, must fail)", rescueIxs(g, app.relayKey.publicKey, 9, app.programId), app.relayKey);
      } catch (e) {
        return `refused: ${errCode(e)}`;
      }
      throw new Error("RESCUE OF A CANCELLED GUARD SUCCEEDED");
    });
    await step("Guard B: close", async () => {
      const g = (await app.guard(guardB))!;
      return explorerTx(await app.closeGuard(g));
    });
  } catch (e) {
    if (!(e instanceof Abort)) {
      results.push({ step: "unexpected error", status: "fail", detail: (e as Error).stack });
      log(String((e as Error).stack));
    }
  } finally {
    app.stopRelay();
  }
  return finish(app, results);
}

class Abort extends Error {}

function finish(app: App, results: Result[]) {
  const log = app.log;
  log("\n================ E2E RESULT ================");
  for (const r of results) log(`${r.status === "pass" ? "PASS" : r.status === "fail" ? "FAIL" : "SKIP"}  ${r.step}`);
  log("\n================ METRICS ===================");
  log(app.metrics.report());
  log(`\nmetrics saved to ${app.metrics.save(STATE)}`);
  const failed = results.filter((r) => r.status === "fail").length;
  return failed === 0;
}

async function resolveMint(app: App, token: string) {
  const a = await app.cg.resolve(token);
  if (!a) throw new Error(`cannot resolve ${token}`);
  return a;
}

const errCode = explainError;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
