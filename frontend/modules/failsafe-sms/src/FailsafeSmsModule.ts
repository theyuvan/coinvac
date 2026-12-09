import { NativeModule, requireOptionalNativeModule } from "expo-modules-core";

export interface IncomingSms {
  from: string;
  body: string;
  timestamp: number;
}

type Events = {
  onSmsReceived: (sms: IncomingSms) => void;
};

declare class FailsafeSmsNative extends NativeModule<Events> {
  hasTelephony(): boolean;
  hasPermissions(): boolean;
  sendSms(to: string, body: string): Promise<number>;
  drainInbox(): IncomingSms[];
  startRelayService(title: string, text: string): void;
  updateRelayService(title: string, text: string): void;
  stopRelayService(): void;
  isRelayServiceRunning(): boolean;
  isIgnoringBatteryOptimizations(): boolean;
  requestIgnoreBatteryOptimizations(): void;
}

/** null on platforms without the native module (iOS, web, Expo Go). */
export default requireOptionalNativeModule<FailsafeSmsNative>("FailsafeSms");
