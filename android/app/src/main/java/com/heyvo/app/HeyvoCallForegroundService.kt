/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
package com.heyvo.app

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Keeps Android microphone capture, camera capture (when granted for video calls),
 * CPU wake lock, and Wi-Fi low-latency mode alive during active calls even when the
 * user switches apps or locks the screen.
 */
class HeyvoCallForegroundService : Service() {

  companion object {
    const val CHANNEL_ID = "heyvo_ongoing_calls_v1"
    const val NOTIFICATION_ID = 75001
    const val ACTION_START = "com.heyvo.app.ACTION_START_CALL_SERVICE"
    const val ACTION_UPDATE = "com.heyvo.app.ACTION_UPDATE_CALL_SERVICE"
    const val ACTION_STOP = "com.heyvo.app.ACTION_STOP_CALL_SERVICE"
    const val EXTRA_CALL_ID = "heyvo_call_id"
    const val EXTRA_CALLER_NAME = "heyvo_caller_name"
    const val EXTRA_IS_VIDEO = "heyvo_is_video"

    @Volatile
    var isRunning: Boolean = false
      private set

    fun start(
      context: Context,
      callId: String? = null,
      callerName: String? = null,
      isVideo: Boolean = false
    ) {
      val appCtx = context.applicationContext
      val intent = Intent(appCtx, HeyvoCallForegroundService::class.java).apply {
        action = if (isRunning) ACTION_UPDATE else ACTION_START
        if (!callId.isNullOrBlank()) putExtra(EXTRA_CALL_ID, callId.trim().lowercase())
        if (!callerName.isNullOrBlank()) putExtra(EXTRA_CALLER_NAME, callerName.trim())
        putExtra(EXTRA_IS_VIDEO, isVideo)
      }
      try {
        ContextCompat.startForegroundService(appCtx, intent)
      } catch (_: Throwable) {
        // Fallback when background start restrictions disallow immediate FGS
        try {
          appCtx.startService(intent)
        } catch (_: Throwable) {}
      }
    }

    fun stop(context: Context) {
      val appCtx = context.applicationContext
      isRunning = false
      try {
        appCtx.stopService(Intent(appCtx, HeyvoCallForegroundService::class.java))
      } catch (_: Throwable) {}
      try {
        val nm = appCtx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        nm?.cancel(NOTIFICATION_ID)
      } catch (_: Throwable) {}
    }
  }

  private var wakeLock: PowerManager.WakeLock? = null
  private var wifiLock: WifiManager.WifiLock? = null
  private var currentCallId: String = ""
  private var currentCallerName: String = "HEYVO Encrypted Call"
  private var currentIsVideo: Boolean = false

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      stopSelf()
      return START_NOT_STICKY
    }

    intent?.getStringExtra(EXTRA_CALL_ID)?.takeIf { it.isNotBlank() }?.let {
      currentCallId = it.trim().lowercase()
    }
    intent?.getStringExtra(EXTRA_CALLER_NAME)?.takeIf { it.isNotBlank() }?.let {
      currentCallerName = it.trim()
    }
    if (intent?.hasExtra(EXTRA_IS_VIDEO) == true) {
      currentIsVideo = intent.getBooleanExtra(EXTRA_IS_VIDEO, currentIsVideo)
    }

    ensureChannel()
    acquireLocks()
    promoteToForeground()
    isRunning = true

    return START_NOT_STICKY
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    super.onTaskRemoved(rootIntent)
    releaseLocks()
    isRunning = false
    stopSelf()
  }

  override fun onDestroy() {
    isRunning = false
    releaseLocks()
    try {
      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
      nm?.cancel(NOTIFICATION_ID)
    } catch (_: Throwable) {}
    super.onDestroy()
  }

  private fun ensureChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
    if (nm.getNotificationChannel(CHANNEL_ID) != null) return

    val channel = NotificationChannel(
      CHANNEL_ID,
      "Active Voice & Video Calls",
      NotificationManager.IMPORTANCE_LOW
    ).apply {
      description = "Ongoing encrypted call notification with quick return and hang-up controls"
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      setSound(null, null)
      enableVibration(false)
      setShowBadge(false)
    }
    nm.createNotificationChannel(channel)
  }

  private fun computeForegroundServiceType(): Int {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      return 0
    }
    var fgsType = 0
    val hasMic = ContextCompat.checkSelfPermission(
      this,
      Manifest.permission.RECORD_AUDIO
    ) == PackageManager.PERMISSION_GRANTED
    val hasCam = ContextCompat.checkSelfPermission(
      this,
      Manifest.permission.CAMERA
    ) == PackageManager.PERMISSION_GRANTED

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      if (hasMic) {
        fgsType = fgsType or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
      }
      if (currentIsVideo && hasCam) {
        fgsType = fgsType or ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA
      }
    }
    if (fgsType == 0) {
      fgsType = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
    }
    return fgsType
  }

  private fun promoteToForeground() {
    val openIntent = (packageManager.getLaunchIntentForPackage(packageName)
      ?: Intent(this, MainActivity::class.java)).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or
        Intent.FLAG_ACTIVITY_SINGLE_TOP or
        Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
      putExtra(HeyvoIncomingCallModule.EXTRA_CALL_ACTION, "open_active")
      if (currentCallId.isNotEmpty()) {
        putExtra(HeyvoIncomingCallModule.EXTRA_CALL_ID, currentCallId)
      }
    }

    val hangupIntent = Intent(this, HeyvoIncomingCallReceiver::class.java).apply {
      action = HeyvoIncomingCallModule.ACTION_HANGUP
      putExtra(HeyvoIncomingCallModule.EXTRA_CALL_ACTION, "hangup")
      putExtra(HeyvoIncomingCallModule.EXTRA_CALL_ID, currentCallId.ifEmpty { "active" })
    }

    val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
    val openPi = PendingIntent.getActivity(this, 8101, openIntent, piFlags)
    val hangupPi = PendingIntent.getBroadcast(this, 8102, hangupIntent, piFlags)

    val subtitle = if (currentIsVideo) {
      "Encrypted video call in progress • Tap to return"
    } else {
      "Encrypted audio call in progress • Tap to return"
    }

    val builder = NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(R.drawable.notification_icon)
      .setContentTitle(currentCallerName)
      .setContentText(subtitle)
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setOngoing(true)
      .setSilent(true)
      .setOnlyAlertOnce(true)
      .setUsesChronometer(true)
      .setContentIntent(openPi)

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val person = Person.Builder().setName(currentCallerName).setImportant(true).build()
      builder.setStyle(
        NotificationCompat.CallStyle.forOngoingCall(person, hangupPi)
          .setIsVideo(currentIsVideo)
      )
    } else {
      builder.addAction(0, "End Call", hangupPi)
    }

    val notification = builder.build()
    val fgsType = computeForegroundServiceType()
    try {
      ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, fgsType)
    } catch (_: Throwable) {
      // Fallback: try strictly microphone-only if camera FGS was gated while backgrounded
      try {
        val safeType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
        } else {
          0
        }
        ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, safeType)
      } catch (_: Throwable) {}
    }
  }

  private fun acquireLocks() {
    try {
      if (wakeLock == null) {
        val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
        wakeLock = pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "heyvo:ActiveCallWakeLock")?.apply {
          setReferenceCounted(false)
        }
      }
      if (wakeLock?.isHeld == false) {
        wakeLock?.acquire(4 * 60 * 60 * 1000L)
      }
    } catch (_: Throwable) {}

    try {
      if (wifiLock == null) {
        val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
        val lockMode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          WifiManager.WIFI_MODE_FULL_LOW_LATENCY
        } else {
          @Suppress("DEPRECATION")
          WifiManager.WIFI_MODE_FULL_HIGH_PERF
        }
        wifiLock = wm?.createWifiLock(lockMode, "heyvo:ActiveCallWifiLock")?.apply {
          setReferenceCounted(false)
        }
      }
      if (wifiLock?.isHeld == false) {
        wifiLock?.acquire()
      }
    } catch (_: Throwable) {}
  }

  private fun releaseLocks() {
    try {
      if (wakeLock?.isHeld == true) {
        wakeLock?.release()
      }
    } catch (_: Throwable) {}
    wakeLock = null

    try {
      if (wifiLock?.isHeld == true) {
        wifiLock?.release()
      }
    } catch (_: Throwable) {}
    wifiLock = null
  }
}
