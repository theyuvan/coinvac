package expo.modules.failsafesms

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.telephony.SmsManager
import androidx.core.content.ContextCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger

class FailsafeSmsModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("NO_CONTEXT", "React context unavailable", null)

  override fun definition() = ModuleDefinition {
    Name("FailsafeSms")

    Events("onSmsReceived")

    OnCreate {
      SmsBus.listener = { sms -> sendEvent("onSmsReceived", sms.toMap()) }
    }

    OnDestroy {
      SmsBus.listener = null
    }

    /** True if the device can send SMS at all (has telephony). Emulators report true. */
    Function("hasTelephony") {
      context.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY)
    }

    Function("hasPermissions") {
      granted(Manifest.permission.SEND_SMS) && granted(Manifest.permission.RECEIVE_SMS)
    }

    /**
     * Sends an SMS, split into parts when longer than one message.
     * Resolves when every part is accepted by the radio; rejects with the radio's error.
     */
    AsyncFunction("sendSms") { to: String, body: String, promise: Promise ->
      if (!granted(Manifest.permission.SEND_SMS)) {
        promise.reject(CodedException("NO_PERMISSION", "SEND_SMS not granted", null))
        return@AsyncFunction
      }
      sendMultipart(to, body, promise)
    }

    /** SMS that arrived while JS was not listening (drained once on startup). */
    Function("drainInbox") {
      SmsBus.drain(context).map { it.toMap() }
    }

    /** Starts the Relay mode foreground service (keeps the process and CPU alive). */
    Function("startRelayService") { title: String, text: String ->
      val i = Intent(context, RelayForegroundService::class.java)
        .putExtra(RelayForegroundService.EXTRA_TITLE, title)
        .putExtra(RelayForegroundService.EXTRA_TEXT, text)
      ContextCompat.startForegroundService(context, i)
    }

    /** Updates the persistent notification text (e.g. "Watching 3 guards"). */
    Function("updateRelayService") { title: String, text: String ->
      if (RelayForegroundService.running) {
        val i = Intent(context, RelayForegroundService::class.java)
          .setAction(RelayForegroundService.ACTION_UPDATE)
          .putExtra(RelayForegroundService.EXTRA_TITLE, title)
          .putExtra(RelayForegroundService.EXTRA_TEXT, text)
        context.startService(i)
      }
    }

    Function("stopRelayService") {
      context.stopService(Intent(context, RelayForegroundService::class.java))
    }

    Function("isRelayServiceRunning") {
      RelayForegroundService.running
    }

    Function("isIgnoringBatteryOptimizations") {
      val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
      pm.isIgnoringBatteryOptimizations(context.packageName)
    }

    /** Opens the system prompt to exempt the app from battery optimisation (relay phones). */
    @SuppressLint("BatteryLife")
    Function("requestIgnoreBatteryOptimizations") {
      val i = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS)
        .setData(Uri.parse("package:${context.packageName}"))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(i)
    }
  }

  private fun granted(p: String) =
    ContextCompat.checkSelfPermission(context, p) == PackageManager.PERMISSION_GRANTED

  @Suppress("DEPRECATION")
  private fun smsManager(): SmsManager =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) context.getSystemService(SmsManager::class.java)
    else SmsManager.getDefault()

  private fun sendMultipart(to: String, body: String, promise: Promise) {
    val sms = smsManager()
    val parts = sms.divideMessage(body)
    val action = "expo.modules.failsafesms.SENT.${UUID.randomUUID()}"
    val remaining = AtomicInteger(parts.size)
    var failed: String? = null

    val receiver = object : BroadcastReceiver() {
      override fun onReceive(c: Context, intent: Intent) {
        if (resultCode != Activity.RESULT_OK && failed == null) failed = radioError(resultCode)
        if (remaining.decrementAndGet() == 0) {
          try { context.unregisterReceiver(this) } catch (_: Exception) {}
          val err = failed
          if (err == null) promise.resolve(parts.size)
          else promise.reject(CodedException("SEND_FAILED", err, null))
        }
      }
    }
    ContextCompat.registerReceiver(context, receiver, IntentFilter(action), ContextCompat.RECEIVER_NOT_EXPORTED)

    val sent = ArrayList<PendingIntent>(parts.size)
    for (i in parts.indices) {
      val intent = Intent(action).setPackage(context.packageName)
      sent.add(PendingIntent.getBroadcast(context, i, intent, PendingIntent.FLAG_ONE_SHOT or PendingIntent.FLAG_IMMUTABLE))
    }
    try {
      if (parts.size == 1) sms.sendTextMessage(to, null, body, sent[0], null)
      else sms.sendMultipartTextMessage(to, null, parts, sent, null)
    } catch (e: Exception) {
      try { context.unregisterReceiver(receiver) } catch (_: Exception) {}
      promise.reject(CodedException("SEND_FAILED", e.message ?: "send failed", e))
    }
  }

  private fun radioError(code: Int): String = when (code) {
    SmsManager.RESULT_ERROR_GENERIC_FAILURE -> "generic failure"
    SmsManager.RESULT_ERROR_NO_SERVICE -> "no service"
    SmsManager.RESULT_ERROR_NULL_PDU -> "null PDU"
    SmsManager.RESULT_ERROR_RADIO_OFF -> "radio off"
    else -> "error $code"
  }
}
