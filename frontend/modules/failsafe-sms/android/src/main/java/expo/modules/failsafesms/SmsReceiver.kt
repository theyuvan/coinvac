package expo.modules.failsafesms

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.provider.Telephony
import com.facebook.react.HeadlessJsTaskService
import org.json.JSONArray
import org.json.JSONObject

data class IncomingSms(val from: String, val body: String, val timestamp: Long) {
  fun toMap(): Map<String, Any> = mapOf("from" to from, "body" to body, "timestamp" to timestamp)
  fun toJson(): JSONObject = JSONObject().put("from", from).put("body", body).put("timestamp", timestamp)

  companion object {
    fun fromJson(o: JSONObject) = IncomingSms(o.getString("from"), o.getString("body"), o.getLong("timestamp"))
  }
}

/**
 * Delivers incoming SMS to JS. Order of preference:
 *  1. live module listener (app or relay service running),
 *  2. headless JS task (process was dead; RN boots just for this message),
 *  3. persisted inbox, drained by JS on next start.
 */
object SmsBus {
  @Volatile var listener: ((IncomingSms) -> Unit)? = null
  private const val PREFS = "failsafe_sms_inbox"
  private const val KEY = "pending"
  private const val MAX = 50

  fun deliver(context: Context, sms: IncomingSms) {
    val l = listener
    if (l != null) {
      l(sms)
      return
    }
    persist(context, sms)
    try {
      val i = Intent(context, SmsHeadlessTaskService::class.java)
        .putExtra("from", sms.from).putExtra("body", sms.body).putExtra("timestamp", sms.timestamp)
      context.startService(i)
      HeadlessJsTaskService.acquireWakeLockNow(context)
    } catch (_: Exception) {
      // Background start not allowed (Android 12+ without a foreground service): stays in the inbox.
    }
  }

  @Synchronized
  private fun persist(context: Context, sms: IncomingSms) {
    val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val arr = JSONArray(p.getString(KEY, "[]"))
    arr.put(sms.toJson())
    while (arr.length() > MAX) arr.remove(0)
    p.edit().putString(KEY, arr.toString()).apply()
  }

  @Synchronized
  fun drain(context: Context): List<IncomingSms> {
    val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val arr = JSONArray(p.getString(KEY, "[]"))
    p.edit().putString(KEY, "[]").apply()
    return (0 until arr.length()).map { IncomingSms.fromJson(arr.getJSONObject(it)) }
  }
}

class SmsReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
    val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent) ?: return
    // A multipart SMS arrives as several PDUs in one broadcast: join them per sender.
    val bySender = LinkedHashMap<String, StringBuilder>()
    var ts = System.currentTimeMillis()
    for (m in messages) {
      val from = m.displayOriginatingAddress ?: m.originatingAddress ?: continue
      bySender.getOrPut(from) { StringBuilder() }.append(m.displayMessageBody ?: m.messageBody ?: "")
      ts = m.timestampMillis
    }
    for ((from, body) in bySender) SmsBus.deliver(context, IncomingSms(from, body.toString(), ts))
  }
}

/** Headless JS entry: JS registers `AppRegistry.registerHeadlessTask("FailsafeSmsTask", ...)`. */
class SmsHeadlessTaskService : HeadlessJsTaskService() {
  override fun getTaskConfig(intent: Intent?): com.facebook.react.jstasks.HeadlessJsTaskConfig? {
    val extras: Bundle = intent?.extras ?: return null
    return com.facebook.react.jstasks.HeadlessJsTaskConfig(
      "FailsafeSmsTask",
      com.facebook.react.bridge.Arguments.fromBundle(extras),
      60_000,
      true
    )
  }
}
