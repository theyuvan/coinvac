/**
 * Glue between the native module and the shared relay engine.
 * The app calls startAndroidRelay() when the user turns Relay mode on.
 */
import { AppRegistry, PermissionsAndroid, Platform } from "react-native";
import type { Keypair } from "@solana/web3.js";
import type { Connection } from "@solana/web3.js";
import { CoinGecko, RelayEngine, proxyPush, proxyStopCheck, type KV, type RelayEvent } from "@failsafe/core";
import Sms, { type IncomingSms } from "./FailsafeSmsModule";

export const HEADLESS_TASK = "FailsafeSmsTask";

/** Ask for SMS permissions. Optional: everything works over internet if denied. */
export async function requestSmsPermissions(): Promise<boolean> {
  if (Platform.OS !== "android" || !Sms) return false;
  const res = await PermissionsAndroid.requestMultiple([
    PermissionsAndroid.PERMISSIONS.SEND_SMS,
    PermissionsAndroid.PERMISSIONS.RECEIVE_SMS,
  ]);
  return Object.values(res).every((r) => r === PermissionsAndroid.RESULTS.GRANTED);
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (Platform.OS !== "android" || Number(Platform.Version) < 33) return true;
  const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  return r === PermissionsAndroid.RESULTS.GRANTED;
}

export interface AndroidRelayOptions {
  connection: Connection;
  proxyBase: string;
  relayKeypair: Keypair;
  store: KV;
  onEvent?: (e: RelayEvent) => void;
  graceMs?: number;
  pollMs?: number;
}

let engine: RelayEngine | null = null;
let sub: { remove(): void } | null = null;

async function handle(e: RelayEngine, sms: IncomingSms) {
  const reply = await e.handleSms(sms.from, sms.body);
  if (reply && Sms?.hasPermissions()) await Sms.sendSms(sms.from, reply).catch(() => {});
}

export async function startAndroidRelay(o: AndroidRelayOptions): Promise<RelayEngine> {
  if (engine) return engine;
  const smsOk = !!Sms && Sms.hasPermissions();
  engine = new RelayEngine({
    connection: o.connection,
    coingecko: new CoinGecko(o.proxyBase),
    relayKeypair: o.relayKeypair,
    store: o.store,
    graceMs: o.graceMs,
    pollMs: o.pollMs,
    platform: {
      log: (level, msg) => console[level === "error" ? "warn" : "log"](`[relay] ${msg}`),
      sendSms: smsOk ? async (to, body) => void (await Sms!.sendSms(to, body)) : undefined,
      push: proxyPush(o.proxyBase, o.relayKeypair),
      stoppedAt: proxyStopCheck(o.proxyBase),
      onEvent: (ev) => {
        if (ev.type === "guards") Sms?.updateRelayService("Failsafe relay on", `Watching ${ev.count} guard${ev.count === 1 ? "" : "s"} · Data: CoinGecko`);
        o.onEvent?.(ev);
      },
    },
  });
  Sms?.startRelayService("Failsafe relay on", "Starting · Data: CoinGecko");
  if (Sms) {
    const e = engine;
    sub = Sms.addListener("onSmsReceived", (sms) => void handle(e, sms));
    for (const sms of Sms.drainInbox()) await handle(e, sms);
  }
  engine.start();
  return engine;
}

export function stopAndroidRelay() {
  engine?.stop();
  engine = null;
  sub?.remove();
  sub = null;
  Sms?.stopRelayService();
}

/**
 * Register once at app startup (index.js), before AppRegistry.registerComponent.
 * `getEngine` builds or returns an engine when an SMS wakes a dead process.
 */
export function registerHeadlessSmsTask(getEngine: () => Promise<RelayEngine | null>) {
  AppRegistry.registerHeadlessTask(HEADLESS_TASK, () => async (data: any) => {
    const e = engine ?? (await getEngine());
    if (e) await handle(e, { from: String(data.from), body: String(data.body), timestamp: Number(data.timestamp) });
  });
}
