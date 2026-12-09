/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
package com.heyvo.app

import android.app.ActivityManager
import android.content.Context
import android.os.Handler
import android.os.Looper
import com.google.firebase.messaging.RemoteMessage
import expo.modules.notifications.service.ExpoFirebaseMessagingService

/**
 * Intercepts high-priority data-only FCM call signals when the app is backgrounded or closed
 * (where OS policy permits background execution) so incoming calls display full-screen alerts
 * immediately, while delegating standard encrypted message pushes to ExpoFirebaseMessagingService.
 */
class HeyvoFirebaseMessagingService : ExpoFirebaseMessagingService() {

  private fun isAppInForeground(): Boolean {
    return try {
      val am = getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager ?: return false
      val procs = am.runningAppProcesses ?: return false
      procs.any {
        it.processName == packageName &&
          it.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
      }
    } catch (_: Exception) {
      false
    }
  }

  override fun onMessageReceived(remoteMessage: RemoteMessage) {
    val data = remoteMessage.data
    val type = data["type"]?.trim()
    val callId = data["callId"]?.trim()?.lowercase()

    if (type == "incoming_call" && !callId.isNullOrEmpty()) {
      if (HeyvoIncomingCallModule.isCallEndedRecently(callId)) {
        return
      }
      val callerName =
        data["callerDisplayName"]?.trim()?.takeIf { it.isNotEmpty() }
          ?: data["callerUsername"]?.trim()?.takeIf { it.isNotEmpty() }
          ?: "HEYVO Caller"
      val callType = if (data["callType"]?.trim() == "video") "video" else "audio"

      // Immediately acknowledge ringing state to backend even when JS is paused or woken by FCM
      HeyvoIncomingCallModule.postCallSignalAsync(applicationContext, "/calls/ringing", callId)

      if (isAppInForeground()) {
        // Dispatch natively straight to JS incoming-call handler without triggering duplicate Expo banners
        Handler(Looper.getMainLooper()).post {
          HeyvoIncomingCallModule.dispatchCallAction(applicationContext, "incoming", callId)
        }
        return
      }

      Handler(Looper.getMainLooper()).post {
        HeyvoIncomingCallModule.showIncomingCallNotification(
          applicationContext,
          callId,
          callerName,
          callType
        )
      }
      return
    }

    if (type == "call_ended" && !callId.isNullOrEmpty()) {
      HeyvoIncomingCallModule.markCallEndedAndCancel(applicationContext, callId)
      if (isAppInForeground()) {
        Handler(Looper.getMainLooper()).post {
          HeyvoIncomingCallModule.dispatchCallAction(applicationContext, "ended", callId)
        }
      }
      return
    }

    super.onMessageReceived(remoteMessage)
  }
}
