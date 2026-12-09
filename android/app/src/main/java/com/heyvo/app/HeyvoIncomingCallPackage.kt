/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
package com.heyvo.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.ViewManager
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

class HeyvoIncomingCallModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  init {
    activeReactContext = reactContext
    jsListenerReady = false
  }

  override fun invalidate() {
    super.invalidate()
    jsListenerReady = false
    if (activeReactContext === reactContext) {
      activeReactContext = null
    }
  }

  override fun getName(): String = "HeyvoIncomingCall"

  companion object {
    const val CHANNEL_ID = "heyvo_incoming_calls_v3"
    const val ACTION_INCOMING = "com.heyvo.app.ACTION_INCOMING_CALL"
    const val ACTION_ANSWER = "com.heyvo.app.ACTION_ANSWER_CALL"
    const val ACTION_DECLINE = "com.heyvo.app.ACTION_DECLINE_CALL"
    const val ACTION_HANGUP = "com.heyvo.app.ACTION_HANGUP_CALL"
    const val EXTRA_CALL_ID = "heyvo_call_id"
    const val EXTRA_CALL_ACTION = "heyvo_call_action"
    const val EXTRA_CALL_TYPE = "heyvo_call_type"
    const val EVENT_CALL_ACTION = "HeyvoIncomingCallAction"
    private const val NOTIFICATION_ID_BASE = 74000
    private const val PREFS_NAME = "heyvo_native_call_auth"
    private const val PREF_API_BASE = "api_base_url"
    private const val PREF_ACCESS_TOKEN = "access_token"

    private val networkExecutor = Executors.newSingleThreadExecutor()
    private val endedCallTimestamps = ConcurrentHashMap<String, Long>()
    private val ringtoneLock = Any()

    @Volatile
    private var activeReactContext: ReactApplicationContext? = null

    @Volatile
    private var jsListenerReady = false

    @Volatile
    private var pendingActionCallId: String? = null

    @Volatile
    private var pendingActionType: String? = null

    @Volatile
    private var activeRingingCallId: String? = null

    @Volatile
    private var incomingMediaPlayer: MediaPlayer? = null

    @Volatile
    private var activeVibrator: Vibrator? = null

    fun notificationIdForCall(callId: String): Int =
      NOTIFICATION_ID_BASE + (callId.lowercase().hashCode() and 0x0FFF)

    fun isCallEndedRecently(callId: String): Boolean {
      val key = callId.trim().lowercase()
      val ts = endedCallTimestamps[key] ?: return false
      if (System.currentTimeMillis() - ts > 180_000L) {
        endedCallTimestamps.remove(key)
        return false
      }
      return true
    }

    fun markCallEndedAndCancel(context: Context, callId: String) {
      val key = callId.trim().lowercase()
      if (key.isNotEmpty()) {
        endedCallTimestamps[key] = System.currentTimeMillis()
        cancelNotification(context, key)
      }
      HeyvoCallForegroundService.stop(context.applicationContext)
    }

    private fun resolveVibrator(context: Context): Vibrator? {
      return try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          val vm = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
          vm?.defaultVibrator
        } else {
          @Suppress("DEPRECATION")
          context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
      } catch (_: Throwable) {
        null
      }
    }

    private fun startIncomingVibrationLocked(context: Context) {
      try {
        val vib = resolveVibrator(context) ?: return
        if (!vib.hasVibrator()) return
        val pattern = longArrayOf(0L, 450L, 250L, 450L, 800L)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          vib.vibrate(VibrationEffect.createWaveform(pattern, 0))
        } else {
          @Suppress("DEPRECATION")
          vib.vibrate(pattern, 0)
        }
        activeVibrator = vib
      } catch (_: Throwable) {}
    }

    private fun stopIncomingVibrationLocked() {
      val vib = activeVibrator
      activeVibrator = null
      if (vib != null) {
        try {
          vib.cancel()
        } catch (_: Throwable) {}
      }
    }

    fun startIncomingRingtone(context: Context, callId: String) {
      val normalized = callId.trim().lowercase()
      if (normalized.isEmpty()) return
      synchronized(ringtoneLock) {
        if (activeRingingCallId == normalized && (incomingMediaPlayer != null || activeVibrator != null)) {
          return
        }
        stopIncomingRingtoneLocked()
        val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        val ringerMode = am?.ringerMode ?: AudioManager.RINGER_MODE_NORMAL
        if (ringerMode == AudioManager.RINGER_MODE_SILENT) {
          activeRingingCallId = normalized
          return
        }
        startIncomingVibrationLocked(context)
        if (ringerMode != AudioManager.RINGER_MODE_NORMAL) {
          activeRingingCallId = normalized
          return
        }
        val uri =
          RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            ?: run {
              activeRingingCallId = normalized
              return
            }
        try {
          val player = MediaPlayer().apply {
            setAudioAttributes(
              AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            )
            setDataSource(context.applicationContext, uri)
            isLooping = true
            prepare()
            start()
          }
          incomingMediaPlayer = player
          activeRingingCallId = normalized
        } catch (_: Exception) {
          // Keep vibration active even if ringtone stream fails
          activeRingingCallId = normalized
        }
      }
    }

    fun stopIncomingRingtone() {
      synchronized(ringtoneLock) {
        stopIncomingRingtoneLocked()
      }
    }

    private fun stopIncomingRingtoneLocked() {
      activeRingingCallId = null
      stopIncomingVibrationLocked()
      val player = incomingMediaPlayer
      incomingMediaPlayer = null
      if (player != null) {
        try {
          if (player.isPlaying) {
            player.stop()
          }
        } catch (_: Exception) {}
        try {
          player.release()
        } catch (_: Exception) {}
      }
    }

    fun postCallSignalAsync(
      context: Context,
      path: String,
      callId: String,
      reason: String? = null,
      onComplete: (() -> Unit)? = null
    ) {
      val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      val baseUrl = prefs.getString(PREF_API_BASE, null)?.trim()?.trimEnd('/')
      val token = prefs.getString(PREF_ACCESS_TOKEN, null)?.trim()
      if (baseUrl.isNullOrEmpty() || token.isNullOrEmpty()) {
        onComplete?.invoke()
        return
      }

      networkExecutor.execute {
        var conn: HttpURLConnection? = null
        try {
          val endpoint = URL("$baseUrl$path")
          conn = (endpoint.openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 8000
            readTimeout = 8000
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("Accept", "application/json")
            setRequestProperty("Authorization", "Bearer $token")
          }
          val escapedCallId = callId.replace("\"", "")
          val jsonBody = if (reason != null) {
            """{"callId":"$escapedCallId","reason":"${reason.replace("\"", "")}"}"""
          } else {
            """{"callId":"$escapedCallId"}"""
          }
          OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
            writer.write(jsonBody)
            writer.flush()
          }
          conn.responseCode
        } catch (_: Exception) {
          // Best-effort native push acknowledgement/decline
        } finally {
          conn?.disconnect()
          onComplete?.invoke()
        }
      }
    }

    fun cancelNotification(context: Context, callId: String) {
      val normalized = callId.trim().lowercase()
      if (activeRingingCallId == null || activeRingingCallId == normalized) {
        stopIncomingRingtone()
      }
      try {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        nm.cancel(notificationIdForCall(normalized))
      } catch (_: Exception) {
      }
    }

    fun dispatchCallAction(context: Context, action: String, callId: String) {
      val normalizedId = callId.trim().lowercase()
      if (normalizedId.isEmpty()) return
      if (action == "decline" || action == "hangup" || action == "ended") {
        endedCallTimestamps[normalizedId] = System.currentTimeMillis()
        HeyvoCallForegroundService.stop(context.applicationContext)
      }
      if (action != "incoming") {
        cancelNotification(context, normalizedId)
      }

      val ctx = activeReactContext
      if (ctx != null && ctx.hasActiveReactInstance() && jsListenerReady) {
        try {
          val params = Arguments.createMap().apply {
            putString("action", action)
            putString("callId", normalizedId)
          }
          ctx
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(EVENT_CALL_ACTION, params)
          if (pendingActionCallId == normalizedId) {
            pendingActionCallId = null
            pendingActionType = null
          }
          return
        } catch (_: Throwable) {
          // Fall through to pending action queue if Catalyst teardown occurs mid-emit
        }
      }
      pendingActionCallId = normalizedId
      pendingActionType = action
    }

    fun handleIntent(context: Context, intent: Intent?) {
      if (intent == null) return
      val action = intent.getStringExtra(EXTRA_CALL_ACTION) ?: return
      val callId = intent.getStringExtra(EXTRA_CALL_ID) ?: ""
      if (
        action == "answer" ||
        action == "decline" ||
        action == "open" ||
        action == "open_active" ||
        action == "hangup"
      ) {
        if (callId.isNotBlank()) {
          dispatchCallAction(context, action, callId)
        } else if (action == "open_active") {
          dispatchCallAction(context, action, "active")
        }
        intent.removeExtra(EXTRA_CALL_ACTION)
      }
    }

    fun ensureChannel(context: Context) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
      if (nm.getNotificationChannel(CHANNEL_ID) != null) return

      val channel = NotificationChannel(
        CHANNEL_ID,
        "Incoming Voice & Video Calls",
        NotificationManager.IMPORTANCE_HIGH
      ).apply {
        description = "High-priority full-screen alerts for encrypted incoming HEYVO calls"
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        enableVibration(true)
        vibrationPattern = longArrayOf(0, 450, 250, 450, 800)
        // Looping ringtone + vibration are controlled deterministically by HeyvoIncomingCallModule
        // so system channel sound never overlaps or truncates ringing.
        setSound(null, null)
        setBypassDnd(true)
      }
      nm.createNotificationChannel(channel)
    }

    fun showIncomingCallNotification(
      context: Context,
      callId: String,
      callerName: String,
      callType: String
    ) {
      val ctx = context.applicationContext
      val normalizedId = callId.trim().lowercase()
      if (normalizedId.isEmpty() || isCallEndedRecently(normalizedId)) return

      ensureChannel(ctx)

      val launchIntent = (ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)
        ?: Intent(ctx, MainActivity::class.java)).apply {
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        putExtra(EXTRA_CALL_ACTION, "open")
        putExtra(EXTRA_CALL_ID, normalizedId)
        putExtra(EXTRA_CALL_TYPE, callType)
      }

      val answerIntent = Intent(ctx, MainActivity::class.java).apply {
        action = ACTION_ANSWER
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        putExtra(EXTRA_CALL_ACTION, "answer")
        putExtra(EXTRA_CALL_ID, normalizedId)
        putExtra(EXTRA_CALL_TYPE, callType)
      }

      val declineIntent = Intent(ctx, HeyvoIncomingCallReceiver::class.java).apply {
        action = ACTION_DECLINE
        putExtra(EXTRA_CALL_ACTION, "decline")
        putExtra(EXTRA_CALL_ID, normalizedId)
        putExtra(EXTRA_CALL_TYPE, callType)
      }

      val baseFlags = PendingIntent.FLAG_UPDATE_CURRENT or
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
      val reqBase = normalizedId.hashCode() and 0x7FFF

      val fullScreenPi = PendingIntent.getActivity(ctx, reqBase + 1, launchIntent, baseFlags)
      val answerPi = PendingIntent.getActivity(ctx, reqBase + 2, answerIntent, baseFlags)
      val declinePi = PendingIntent.getBroadcast(ctx, reqBase + 3, declineIntent, baseFlags)

      val callerLabel = callerName.ifBlank { "HEYVO Caller" }
      val subtitle = if (callType == "video") "Incoming HEYVO encrypted video call" else "Incoming HEYVO encrypted audio call"

      val builder = NotificationCompat.Builder(ctx, CHANNEL_ID)
        .setSmallIcon(R.drawable.notification_icon)
        .setContentTitle(callerLabel)
        .setContentText(subtitle)
        .setCategory(NotificationCompat.CATEGORY_CALL)
        .setPriority(NotificationCompat.PRIORITY_MAX)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setOngoing(true)
        .setAutoCancel(false)
        .setOnlyAlertOnce(true)
        .setDefaults(NotificationCompat.DEFAULT_VIBRATE)
        .setContentIntent(fullScreenPi)
        .setFullScreenIntent(fullScreenPi, true)

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val callerPerson = Person.Builder().setName(callerLabel).setImportant(true).build()
        builder.setStyle(
          NotificationCompat.CallStyle.forIncomingCall(callerPerson, declinePi, answerPi)
            .setIsVideo(callType == "video")
        )
      } else {
        builder
          .addAction(0, "Decline", declinePi)
          .addAction(0, "Answer", answerPi)
      }

      val built = builder.build()
      built.flags = built.flags or Notification.FLAG_NO_CLEAR

      val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
      nm.notify(notificationIdForCall(normalizedId), built)
      startIncomingRingtone(ctx, normalizedId)
    }
  }

  @ReactMethod
  fun addListener(eventName: String) {
    // Required for NativeEventEmitter
  }

  @ReactMethod
  fun removeListeners(count: Int) {
    // Required for NativeEventEmitter
  }

  @ReactMethod
  fun markCallListenersReady() {
    jsListenerReady = true
  }

  @ReactMethod
  fun syncAuthContext(apiBaseUrl: String?, accessToken: String?) {
    val prefs = reactContext.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    prefs.edit().apply {
      if (apiBaseUrl.isNullOrBlank()) remove(PREF_API_BASE) else putString(PREF_API_BASE, apiBaseUrl.trim())
      if (accessToken.isNullOrBlank()) remove(PREF_ACCESS_TOKEN) else putString(PREF_ACCESS_TOKEN, accessToken.trim())
    }.apply()
  }

  @ReactMethod
  fun consumeInitialCallAction(promise: Promise) {
    val action = pendingActionType
    val callId = pendingActionCallId
    pendingActionType = null
    pendingActionCallId = null
    if (action != null && callId != null) {
      val map = Arguments.createMap().apply {
        putString("action", action)
        putString("callId", callId)
      }
      promise.resolve(map)
    } else {
      promise.resolve(null)
    }
  }

  @ReactMethod
  fun showIncomingCallNotification(callId: String?, callerName: String?, callType: String?) {
    val safeId = callId?.trim().orEmpty()
    if (safeId.isEmpty()) return
    Companion.showIncomingCallNotification(
      reactContext.applicationContext,
      safeId,
      callerName?.trim().orEmpty(),
      callType?.trim().orEmpty().ifEmpty { "audio" }
    )
  }

  @ReactMethod
  fun cancelIncomingCallNotification(callId: String?) {
    val safeId = callId?.trim().orEmpty()
    if (safeId.isNotEmpty()) {
      Companion.markCallEndedAndCancel(reactContext.applicationContext, safeId)
    } else {
      Companion.stopIncomingRingtone()
      HeyvoCallForegroundService.stop(reactContext.applicationContext)
    }
  }

  @ReactMethod
  fun startIncomingRingtone(callId: String?) {
    val safeId = callId?.trim().orEmpty().ifEmpty { "active" }
    Companion.startIncomingRingtone(reactContext.applicationContext, safeId)
  }

  @ReactMethod
  fun stopIncomingRingtone() {
    Companion.stopIncomingRingtone()
  }

  @ReactMethod
  fun getCallNotificationPermissionStatus(promise: Promise) {
    try {
      val ctx = reactContext.applicationContext
      val notifEnabled = NotificationManagerCompat.from(ctx).areNotificationsEnabled()
      val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
      val fullScreenAllowed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        nm?.canUseFullScreenIntent() ?: true
      } else {
        true
      }
      val map = Arguments.createMap().apply {
        putBoolean("notificationsEnabled", notifEnabled)
        putBoolean("fullScreenIntentAllowed", fullScreenAllowed)
        putBoolean("canUseFullScreenIntent", fullScreenAllowed)
        putInt("androidApiLevel", Build.VERSION.SDK_INT)
      }
      promise.resolve(map)
    } catch (e: Exception) {
      promise.reject("PERM_CHECK_FAILED", e)
    }
  }

  @ReactMethod
  fun openFullScreenIntentSettings() {
    try {
      val ctx = reactContext.applicationContext
      val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        Intent(
          Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,
          Uri.parse("package:${ctx.packageName}")
        )
      } else {
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
          putExtra(Settings.EXTRA_APP_PACKAGE, ctx.packageName)
        }
      }
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      ctx.startActivity(intent)
    } catch (_: Exception) {}
  }
}

class HeyvoIncomingCallReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val action = intent.getStringExtra(HeyvoIncomingCallModule.EXTRA_CALL_ACTION) ?: return
    val callId = intent.getStringExtra(HeyvoIncomingCallModule.EXTRA_CALL_ID) ?: return
    val appCtx = context.applicationContext

    if (action == "decline") {
      val pendingResult = goAsync()
      HeyvoIncomingCallModule.dispatchCallAction(appCtx, action, callId)
      HeyvoIncomingCallModule.postCallSignalAsync(appCtx, "/calls/reject", callId, "rejected") {
        pendingResult.finish()
      }
      return
    }

    if (action == "hangup") {
      val pendingResult = goAsync()
      HeyvoIncomingCallModule.dispatchCallAction(appCtx, action, callId)
      if (callId != "active") {
        HeyvoIncomingCallModule.postCallSignalAsync(appCtx, "/calls/end", callId, "hangup") {
          pendingResult.finish()
        }
      } else {
        pendingResult.finish()
      }
      return
    }

    HeyvoIncomingCallModule.dispatchCallAction(appCtx, action, callId)
  }
}

class HeyvoIncomingCallPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(HeyvoIncomingCallModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
