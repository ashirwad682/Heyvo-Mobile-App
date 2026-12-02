/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
package com.heyvo.app

import android.app.Activity
import android.app.PictureInPictureParams
import android.content.pm.PackageManager
import android.os.Build
import android.util.Rational
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule

class HeyvoPictureInPictureModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    const val EVENT_PIP_CHANGED = "HeyvoPictureInPictureChanged"

    @Volatile
    var autoEnterOnLeave: Boolean = false

    @Volatile
    private var desiredWidth: Int = 9

    @Volatile
    private var desiredHeight: Int = 16

    @Volatile
    private var activeReactContext: ReactApplicationContext? = null

    fun isPipFeatureSupported(activity: Activity?): Boolean {
      if (activity == null) return false
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
      return activity.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
    }

    private fun safeRational(width: Int, height: Int): Rational {
      val w = if (width > 0) width else 9
      val h = if (height > 0) height else 16
      val ratio = w.toDouble() / h.toDouble()
      // Android enforces aspect ratio between 1/2.39 and 2.39
      return when {
        ratio < 0.45 -> Rational(9, 19)
        ratio > 2.2 -> Rational(21, 10)
        else -> Rational(w, h)
      }
    }

    fun enterPipModeOnActivity(activity: Activity?): Boolean {
      if (activity == null || !isPipFeatureSupported(activity)) return false
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
      return try {
        val builder = PictureInPictureParams.Builder()
          .setAspectRatio(safeRational(desiredWidth, desiredHeight))
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          builder.setAutoEnterEnabled(autoEnterOnLeave)
          builder.setSeamlessResizeEnabled(true)
        }
        activity.enterPictureInPictureMode(builder.build())
      } catch (_: Throwable) {
        false
      }
    }

    fun emitPipModeChanged(isInPip: Boolean) {
      val ctx = activeReactContext ?: return
      if (!ctx.hasActiveReactInstance()) return
      try {
        val payload = Arguments.createMap().apply {
          putBoolean("isInPictureInPictureMode", isInPip)
        }
        ctx
          .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
          .emit(EVENT_PIP_CHANGED, payload)
      } catch (_: Throwable) {
        // Ignore if JS bridge is tearing down
      }
    }
  }

  override fun getName(): String = "HeyvoPictureInPicture"

  override fun initialize() {
    super.initialize()
    activeReactContext = reactContext
  }

  override fun invalidate() {
    if (activeReactContext === reactContext) {
      activeReactContext = null
    }
    autoEnterOnLeave = false
    super.invalidate()
  }

  @ReactMethod
  fun isSupported(promise: Promise) {
    val activity = reactContext.currentActivity
    if (activity != null) {
      promise.resolve(isPipFeatureSupported(activity))
      return
    }
    val supported =
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
        reactContext.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
    promise.resolve(supported)
  }

  @ReactMethod
  fun setAutoEnterOnLeave(enabled: Boolean, aspectWidth: Int, aspectHeight: Int, promise: Promise) {
    autoEnterOnLeave = enabled
    if (aspectWidth > 0 && aspectHeight > 0) {
      desiredWidth = aspectWidth
      desiredHeight = aspectHeight
    }

    val activity = reactContext.currentActivity
    if (activity == null || !isPipFeatureSupported(activity)) {
      promise.resolve(false)
      return
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      activity.runOnUiThread {
        try {
          val params = PictureInPictureParams.Builder()
            .setAspectRatio(safeRational(desiredWidth, desiredHeight))
            .setAutoEnterEnabled(enabled)
            .setSeamlessResizeEnabled(true)
            .build()
          activity.setPictureInPictureParams(params)
          promise.resolve(true)
        } catch (_: Throwable) {
          promise.resolve(false)
        }
      }
      return
    }

    promise.resolve(true)
  }

  @ReactMethod
  fun enterPictureInPicture(aspectWidth: Int, aspectHeight: Int, promise: Promise) {
    if (aspectWidth > 0 && aspectHeight > 0) {
      desiredWidth = aspectWidth
      desiredHeight = aspectHeight
    }

    val activity = reactContext.currentActivity
    if (activity == null || !isPipFeatureSupported(activity)) {
      promise.resolve(false)
      return
    }

    activity.runOnUiThread {
      val entered = enterPipModeOnActivity(activity)
      promise.resolve(entered)
    }
  }
}
