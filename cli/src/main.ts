/**
 * Failsafe CLI.
 *   npm run cli                 interactive app
 *   npm run cli -- e2e [opts]   scripted end-to-end run with metrics
 *     --token BONK --threshold 0.02 (percent) --window 10 (min) --grace 20 (s) --poll 10 (s) --timeout 15 (min)
 */
import { App } from "./app";
import { E2E_DEFAULTS, runE2E } from "./e2e";
import { runInteractive } from "./interactive";

const [cmd, ...rest] = process.argv.slice(2);
const arg = (name: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};

const app = new App();

if (cmd === "e2e") {
  const ok = await runE2E(app, {
    token: arg("token") ?? E2E_DEFAULTS.token,
    thresholdBps: arg("threshold") ? Math.max(1, Math.round(Number(arg("threshold")) * 100)) : E2E_DEFAULTS.thresholdBps,
    windowSecs: arg("window") ? Number(arg("window")) * 60 : E2E_DEFAULTS.windowSecs,
    graceMs: arg("grace") ? Number(arg("grace")) * 1000 : E2E_DEFAULTS.graceMs,
    pollMs: arg("poll") ? Number(arg("poll")) * 1000 : E2E_DEFAULTS.pollMs,
    timeoutMin: arg("timeout") ? Number(arg("timeout")) : E2E_DEFAULTS.timeoutMin,
  });
  process.exit(ok ? 0 : 1);
} else {
  await runInteractive(app);
  process.exit(0);
}
