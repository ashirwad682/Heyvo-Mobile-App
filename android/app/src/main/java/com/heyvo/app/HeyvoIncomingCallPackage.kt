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
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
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

class HeyvoIncomingCallModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  init {
    activeReactContext = reactContext
  }

  override fun getName(): String = "HeyvoIncomingCall"

  companion object {
    const val CHANNEL_ID = "heyvo_incoming_calls_v2"
    const val ACTION_INCOMING = "com.heyvo.app.ACTION_INCOMING_CALL"
    const val ACTION_ANSWER = "com.heyvo.app.ACTION_ANSWER_CALL"
    const val ACTION_DECLINE = "com.heyvo.app.ACTION_DECLINE_CALL"
    const val EXTRA_CALL_ID = "heyvo_call_id"
    const val EXTRA_CALL_ACTION = "heyvo_call_action"
    const val EXTRA_CALL_TYPE = "heyvo_call_type"
    const val EVENT_CALL_ACTION = "HeyvoIncomingCallAction"
    private const val NOTIFICATION_ID_BASE = 74000

    @Volatile
    private var activeReactContext: ReactApplicationContext? = null

    @Volatile
    private var pendingActionCallId: String? = null

    @Volatile
    private var pendingActionType: String? = null

    fun notificationIdForCall(callId: String): Int =
      NOTIFICATION_ID_BASE + (callId.lowercase().hashCode() and 0x0FFF)

    fun cancelNotification(context: Context, callId: String) {
      try {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        nm.cancel(notificationIdForCall(callId))
      } catch (_: Exception) {
      }
    }

    fun dispatchCallAction(context: Context, action: String, callId: String) {
      val normalizedId = callId.trim().lowercase()
      if (normalizedId.isEmpty()) return
      cancelNotification(context, normalizedId)

      val ctx = activeReactContext
      if (ctx != null && ctx.hasActiveReactInstance()) {
        val params = Arguments.createMap().apply {
          putString("action", action)
          putString("callId", normalizedId)
        }
        ctx
          .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
          .emit(EVENT_CALL_ACTION, params)
      } else {
        pendingActionCallId = normalizedId
        pendingActionType = action
      }
    }

    fun handleIntent(context: Context, intent: Intent?) {
      if (intent == null) return
      val action = intent.getStringExtra(EXTRA_CALL_ACTION) ?: return
      val callId = intent.getStringExtra(EXTRA_CALL_ID) ?: return
      if (action == "answer" || action == "decline" || action == "open") {
        dispatchCallAction(context, action, callId)
        intent.removeExtra(EXTRA_CALL_ACTION)
      }
    }

    fun ensureChannel(context: Context) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
      if (nm.getNotificationChannel(CHANNEL_ID) != null) return

      val ringtoneUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
      val audioAttrs = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()

      val channel = NotificationChannel(
        CHANNEL_ID,
        "Incoming Voice & Video Calls",
        NotificationManager.IMPORTANCE_HIGH
      ).apply {
        description = "High-priority full-screen alerts for encrypted incoming HEYVO calls"
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        enableVibration(true)
        vibrationPattern = longArrayOf(0, 450, 250, 450, 600)
        setSound(ringtoneUri, audioAttrs)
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
      if (normalizedId.isEmpty()) return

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
        .setDefaults(NotificationCompat.DEFAULT_SOUND or NotificationCompat.DEFAULT_VIBRATE)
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

      val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
      nm.notify(notificationIdForCall(normalizedId), builder.build())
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
  fun showIncomingCallNotification(callId: String, callerName: String, callType: String) {
    showIncomingCallNotification(reactContext.applicationContext, callId, callerName, callType)
  }

  @ReactMethod
  fun cancelIncomingCallNotification(callId: String) {
    cancelNotification(reactContext.applicationContext, callId)
  }
}

class HeyvoIncomingCallReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val action = intent.getStringExtra(HeyvoIncomingCallModule.EXTRA_CALL_ACTION) ?: return
    val callId = intent.getStringExtra(HeyvoIncomingCallModule.EXTRA_CALL_ID) ?: return
    HeyvoIncomingCallModule.dispatchCallAction(context.applicationContext, action, callId)
  }
}

class HeyvoIncomingCallPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(HeyvoIncomingCallModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
