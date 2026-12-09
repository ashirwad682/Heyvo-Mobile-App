package com.heyvo.app

import android.Manifest
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothHeadset
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.ViewManager

class HeyvoAudioRouterPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
    return listOf(HeyvoAudioRouterModule(reactContext))
  }

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
    return emptyList()
  }
}

class HeyvoAudioRouterModule(
  private val reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {

  companion object {
    const val NAME = "HeyvoAudioRouter"
    const val EVENT_ROUTES_CHANGED = "HeyvoAudioRoutesChanged"
  }

  private val audioManager: AudioManager by lazy {
    reactContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  }
  private val mainHandler = Handler(Looper.getMainLooper())

  private var sessionActive = false
  private var preferSpeakerFallback = false
  private var hasExplicitUserSelection = false
  private var lastSelectedType: String? = null
  private var currentCallId: String? = null
  private var currentCallerName: String? = null
  private var currentIsVideo: Boolean = false
  private var deviceCallback: AudioDeviceCallback? = null
  private var btReceiver: BroadcastReceiver? = null
  private var commDeviceListener: Any? = null
  private var listenerCount = 0
  private var ringbackTrack: AudioTrack? = null
  private val ringbackLock = Any()
  private var routeStabilizeRunnable: Runnable? = null
  private var audioFocusRequest: AudioFocusRequest? = null
  private val audioFocusChangeListener = AudioManager.OnAudioFocusChangeListener { focusChange ->
    if (!sessionActive) return@OnAudioFocusChangeListener
    if (focusChange == AudioManager.AUDIOFOCUS_GAIN ||
      focusChange == AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
    ) {
      mainHandler.post {
        if (!sessionActive) return@post
        try {
          if (audioManager.mode != AudioManager.MODE_IN_COMMUNICATION) {
            audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
          }
          val desired = lastSelectedType
          if (desired != null) {
            applyRouteInternal(desired, null)
            emitRoutesChanged()
          }
        } catch (_: Throwable) {}
      }
    }
  }

  private fun requestCallAudioFocus() {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val existing = audioFocusRequest
        if (existing != null) {
          audioManager.requestAudioFocus(existing)
          return
        }
        val attrs = AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
          .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
          .build()
        val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
          .setAudioAttributes(attrs)
          .setAcceptsDelayedFocusGain(true)
          .setOnAudioFocusChangeListener(audioFocusChangeListener)
          .build()
        audioFocusRequest = req
        audioManager.requestAudioFocus(req)
      } else {
        @Suppress("DEPRECATION")
        audioManager.requestAudioFocus(
          audioFocusChangeListener,
          AudioManager.STREAM_VOICE_CALL,
          AudioManager.AUDIOFOCUS_GAIN_TRANSIENT,
        )
      }
    } catch (_: Throwable) {}
  }

  private fun abandonCallAudioFocus() {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        audioFocusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
        audioFocusRequest = null
      } else {
        @Suppress("DEPRECATION")
        audioManager.abandonAudioFocus(audioFocusChangeListener)
      }
    } catch (_: Throwable) {}
  }

  private fun stopRingbackToneInternal() {
    synchronized(ringbackLock) {
      val track = ringbackTrack
      ringbackTrack = null
      if (track != null) {
        try {
          if (track.playState == AudioTrack.PLAYSTATE_PLAYING) {
            track.stop()
          }
        } catch (_: Throwable) {}
        try {
          track.release()
        } catch (_: Throwable) {}
      }
    }
  }

  private fun buildRingbackPcm16(): ShortArray {
    val sampleRate = 16000
    val totalSamples = sampleRate * 4 // 4.0s loop: 1.5s dual-tone + 2.5s silence
    val toneSamples = (sampleRate * 1.5).toInt()
    val fadeSamples = (sampleRate * 0.03).toInt()
    val pcm = ShortArray(totalSamples)
    val twoPi = 2.0 * Math.PI
    for (i in 0 until toneSamples) {
      val env = when {
        i < fadeSamples -> i.toDouble() / fadeSamples
        i > toneSamples - fadeSamples -> (toneSamples - i).toDouble() / fadeSamples
        else -> 1.0
      }
      val t = i.toDouble() / sampleRate
      val sample = 0.5 * (Math.sin(twoPi * 440.0 * t) + Math.sin(twoPi * 480.0 * t))
      pcm[i] = (sample * env * 4200.0).toInt().coerceIn(-32767, 32767).toShort()
    }
    return pcm
  }

  override fun getName(): String = NAME

  @ReactMethod
  fun addListener(eventName: String) {
    listenerCount += 1
  }

  @ReactMethod
  fun removeListeners(count: Int) {
    listenerCount = (listenerCount - count).coerceAtLeast(0)
  }

  private fun hasBluetoothConnectPermission(): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
      return true
    }
    return ContextCompat.checkSelfPermission(
      reactContext,
      Manifest.permission.BLUETOOTH_CONNECT
    ) == PackageManager.PERMISSION_GRANTED
  }

  private fun isBluetoothDeviceType(type: Int): Boolean {
    return type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
      type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
      (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
        (type == AudioDeviceInfo.TYPE_BLE_HEADSET || type == AudioDeviceInfo.TYPE_BLE_SPEAKER)) ||
      (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P &&
        type == AudioDeviceInfo.TYPE_HEARING_AID)
  }

  private fun isBluetoothCommDeviceType(type: Int): Boolean {
    return type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
      (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
        (type == AudioDeviceInfo.TYPE_BLE_HEADSET || type == AudioDeviceInfo.TYPE_BLE_SPEAKER)) ||
      (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P &&
        type == AudioDeviceInfo.TYPE_HEARING_AID)
  }

  private fun isWiredDeviceType(type: Int): Boolean {
    return type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
      type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
      type == AudioDeviceInfo.TYPE_USB_HEADSET ||
      type == AudioDeviceInfo.TYPE_USB_DEVICE
  }

  private fun classifyDeviceType(type: Int): String {
    return when {
      isBluetoothDeviceType(type) -> "Bluetooth"
      isWiredDeviceType(type) -> "Headset"
      type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "Speaker"
      type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> "Phone"
      else -> "Phone"
    }
  }

  private fun getFriendlyDeviceName(device: AudioDeviceInfo, routeType: String): String {
    val raw = try {
      device.productName?.toString()?.trim().orEmpty()
    } catch (_: Throwable) {
      ""
    }
    if (raw.isNotEmpty() && !raw.equals("android", ignoreCase = true)) {
      // Avoid generic SoC/model names overwriting Earpiece/Speaker labels
      if (routeType == "Bluetooth" || routeType == "Headset") {
        return raw
      }
    }
    return when (routeType) {
      "Bluetooth" -> "Bluetooth Audio"
      "Headset" -> "Wired Headset"
      "Speaker" -> "Speaker"
      else -> "Phone Earpiece"
    }
  }

  private fun getCandidateCommunicationDevices(): List<AudioDeviceInfo> {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val commDevices = try {
        audioManager.availableCommunicationDevices
      } catch (_: Throwable) {
        emptyList()
      }
      if (commDevices.isNotEmpty()) {
        return commDevices
      }
    }
    return try {
      audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS).toList()
    } catch (_: Throwable) {
      emptyList()
    }
  }

  private fun findCommunicationTarget(routeType: String, deviceId: String?): AudioDeviceInfo? {
    val commDevices = getCandidateCommunicationDevices()
    if (!deviceId.isNullOrBlank()) {
      val cleanId = deviceId.removePrefix("android:")
      commDevices.firstOrNull { it.id.toString() == cleanId }?.let { return it }
    }

    return when (routeType) {
      "Bluetooth" -> {
        commDevices.firstOrNull { isBluetoothCommDeviceType(it.type) }
          ?: if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) null
          else commDevices.firstOrNull { isBluetoothDeviceType(it.type) }
      }
      "Headset" -> commDevices.firstOrNull { isWiredDeviceType(it.type) }
      "Speaker" -> commDevices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
      else -> commDevices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE }
        ?: commDevices.firstOrNull { isWiredDeviceType(it.type) }
    }
  }

  private fun cancelRouteStabilizer() {
    routeStabilizeRunnable?.let { mainHandler.removeCallbacks(it) }
    routeStabilizeRunnable = null
  }

  private fun scheduleRouteStabilizer() {
    cancelRouteStabilizer()
    val runnable = Runnable {
      if (!sessionActive) return@Runnable
      val desired = lastSelectedType ?: if (preferSpeakerFallback) "Speaker" else "Phone"
      try {
        if (audioManager.mode != AudioManager.MODE_IN_COMMUNICATION) {
          audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
        }
        val (_, currentType) = getActiveDeviceAndType()
        if (currentType != desired) {
          applyRouteInternal(desired, null)
          emitRoutesChanged()
        }
      } catch (_: Throwable) {}
    }
    routeStabilizeRunnable = runnable
    mainHandler.postDelayed(runnable, 450L)
  }

  private fun applyRouteInternal(routeType: String, deviceId: String?): Boolean {
    try {
      if (audioManager.mode != AudioManager.MODE_IN_COMMUNICATION) {
        audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
      }
    } catch (_: Throwable) {}

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val target = findCommunicationTarget(routeType, deviceId)
      try {
        @Suppress("DEPRECATION")
        audioManager.isSpeakerphoneOn = false
        @Suppress("DEPRECATION")
        audioManager.stopBluetoothSco()
        @Suppress("DEPRECATION")
        audioManager.isBluetoothScoOn = false
      } catch (_: Throwable) {}

      if (target != null) {
        val ok = try {
          audioManager.setCommunicationDevice(target)
        } catch (_: Throwable) {
          false
        }
        if (ok) {
          lastSelectedType = classifyDeviceType(target.type)
          return true
        }
      }

      if (routeType == "Phone") {
        try {
          audioManager.clearCommunicationDevice()
          lastSelectedType = "Phone"
          return true
        } catch (_: Throwable) {}
      }
    }

    // Legacy Android (< API 31) fallback
    return try {
      when (routeType) {
        "Bluetooth" -> {
          @Suppress("DEPRECATION")
          audioManager.isSpeakerphoneOn = false
          if (hasBluetoothConnectPermission()) {
            @Suppress("DEPRECATION")
            audioManager.startBluetoothSco()
            @Suppress("DEPRECATION")
            audioManager.isBluetoothScoOn = true
          }
          lastSelectedType = "Bluetooth"
          true
        }
        "Headset" -> {
          @Suppress("DEPRECATION")
          audioManager.stopBluetoothSco()
          @Suppress("DEPRECATION")
          audioManager.isBluetoothScoOn = false
          @Suppress("DEPRECATION")
          audioManager.isSpeakerphoneOn = false
          lastSelectedType = "Headset"
          true
        }
        "Speaker" -> {
          @Suppress("DEPRECATION")
          audioManager.stopBluetoothSco()
          @Suppress("DEPRECATION")
          audioManager.isBluetoothScoOn = false
          @Suppress("DEPRECATION")
          audioManager.isSpeakerphoneOn = true
          lastSelectedType = "Speaker"
          true
        }
        else -> {
          @Suppress("DEPRECATION")
          audioManager.stopBluetoothSco()
          @Suppress("DEPRECATION")
          audioManager.isBluetoothScoOn = false
          @Suppress("DEPRECATION")
          audioManager.isSpeakerphoneOn = false
          lastSelectedType = "Phone"
          true
        }
      }
    } catch (_: Throwable) {
      false
    }
  }

  private fun getActiveDeviceAndType(): Pair<AudioDeviceInfo?, String> {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val active = try {
        audioManager.communicationDevice
      } catch (_: Throwable) {
        null
      }
      if (active != null) {
        return Pair(active, classifyDeviceType(active.type))
      }
    }

    @Suppress("DEPRECATION")
    if (audioManager.isBluetoothScoOn) {
      val bt = getCandidateCommunicationDevices().firstOrNull { isBluetoothDeviceType(it.type) }
      return Pair(bt, "Bluetooth")
    }
    @Suppress("DEPRECATION")
    if (audioManager.isSpeakerphoneOn) {
      val spk = getCandidateCommunicationDevices().firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
      return Pair(spk, "Speaker")
    }
    val wired = getCandidateCommunicationDevices().firstOrNull { isWiredDeviceType(it.type) }
    if (wired != null) {
      return Pair(wired, "Headset")
    }
    val earpiece = getCandidateCommunicationDevices().firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE }
    return Pair(earpiece, "Phone")
  }

  private fun buildRoutesPayload(): WritableMap {
    val allOutputs = try {
      audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS).toList()
    } catch (_: Throwable) {
      emptyList()
    }
    val commDevices = getCandidateCommunicationDevices()
    val merged = (commDevices + allOutputs)
    val (activeDevice, activeType) = getActiveDeviceAndType()

    val routesArray: WritableArray = Arguments.createArray()
    val seenKeys = HashSet<String>()
    var activeName = when (activeType) {
      "Bluetooth" -> "Bluetooth Audio"
      "Headset" -> "Wired Headset"
      "Speaker" -> "Speaker"
      else -> "Phone Earpiece"
    }

    // Also include A2DP-connected Bluetooth devices if SCO device exists with generic name
    val orderedDevices = merged.sortedBy { device ->
      when {
        isBluetoothCommDeviceType(device.type) -> 0
        isBluetoothDeviceType(device.type) -> 1
        isWiredDeviceType(device.type) -> 2
        device.type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> 3
        device.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> 4
        else -> 5
      }
    }

    var hasSpeaker = false
    var hasEarpiece = false

    for (device in orderedDevices) {
      val routeType = classifyDeviceType(device.type)
      if (device.type != AudioDeviceInfo.TYPE_BUILTIN_SPEAKER &&
        device.type != AudioDeviceInfo.TYPE_BUILTIN_EARPIECE &&
        !isBluetoothDeviceType(device.type) &&
        !isWiredDeviceType(device.type)
      ) {
        continue
      }

      if (routeType == "Speaker") {
        if (hasSpeaker) continue
        hasSpeaker = true
      } else if (routeType == "Phone") {
        if (hasEarpiece) continue
        hasEarpiece = true
      }

      val name = getFriendlyDeviceName(device, routeType)
      val dedupKey = "${routeType.lowercase()}:${name.lowercase()}"
      if (seenKeys.contains(dedupKey)) continue
      seenKeys.add(dedupKey)

      val isSelected = if (activeDevice != null) {
        activeDevice.id == device.id || activeType == routeType && (routeType == "Speaker" || routeType == "Phone")
      } else {
        activeType == routeType
      }
      if (isSelected) {
        activeName = name
      }

      val map = Arguments.createMap()
      map.putString("id", "android:${device.id}")
      map.putString("name", name)
      map.putString("type", routeType)
      map.putBoolean("selected", isSelected)
      routesArray.pushMap(map)
    }

    if (!hasEarpiece) {
      val selected = activeType == "Phone"
      if (selected) activeName = "Phone Earpiece"
      val map = Arguments.createMap()
      map.putString("id", "android:earpiece")
      map.putString("name", "Phone Earpiece")
      map.putString("type", "Phone")
      map.putBoolean("selected", selected)
      routesArray.pushMap(map)
    }

    if (!hasSpeaker) {
      val selected = activeType == "Speaker"
      if (selected) activeName = "Speaker"
      val map = Arguments.createMap()
      map.putString("id", "android:speaker")
      map.putString("name", "Speaker")
      map.putString("type", "Speaker")
      map.putBoolean("selected", selected)
      routesArray.pushMap(map)
    }

    val payload = Arguments.createMap()
    payload.putString("activeType", activeType)
    payload.putString("activeName", activeName)
    payload.putArray("routes", routesArray)
    return payload
  }

  private fun emitRoutesChanged() {
    if (!reactContext.hasActiveReactInstance()) return
    try {
      val payload = buildRoutesPayload()
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit(EVENT_ROUTES_CHANGED, payload)
    } catch (_: Throwable) {}
  }

  private fun registerObservers() {
    if (deviceCallback == null) {
      val cb = object : AudioDeviceCallback() {
        override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>) {
          if (!sessionActive) return
          val newlyAddedBt = addedDevices.firstOrNull { isBluetoothDeviceType(it.type) }
          val newlyAddedWired = addedDevices.firstOrNull { isWiredDeviceType(it.type) }
          if (newlyAddedBt != null) {
            applyRouteInternal("Bluetooth", newlyAddedBt.id.toString())
          } else if (newlyAddedWired != null && lastSelectedType != "Bluetooth") {
            applyRouteInternal("Headset", newlyAddedWired.id.toString())
          }
          emitRoutesChanged()
        }

        override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>) {
          if (!sessionActive) return
          val btRemoved = removedDevices.any { isBluetoothDeviceType(it.type) }
          val wiredRemoved = removedDevices.any { isWiredDeviceType(it.type) }
          val remaining = getCandidateCommunicationDevices()
          val hasBt = remaining.any { isBluetoothDeviceType(it.type) }
          val hasWired = remaining.any { isWiredDeviceType(it.type) }

          if ((btRemoved && !hasBt && lastSelectedType == "Bluetooth") ||
            (wiredRemoved && !hasWired && lastSelectedType == "Headset")
          ) {
            val fallback = when {
              hasBt -> "Bluetooth"
              hasWired -> "Headset"
              preferSpeakerFallback -> "Speaker"
              else -> "Phone"
            }
            applyRouteInternal(fallback, null)
          }
          emitRoutesChanged()
        }
      }
      deviceCallback = cb
      audioManager.registerAudioDeviceCallback(cb, mainHandler)
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && commDeviceListener == null) {
      try {
        val listener = AudioManager.OnCommunicationDeviceChangedListener {
          if (sessionActive) {
            emitRoutesChanged()
          }
        }
        commDeviceListener = listener
        audioManager.addOnCommunicationDeviceChangedListener(
          ContextCompat.getMainExecutor(reactContext),
          listener
        )
      } catch (_: Throwable) {}
    }

    if (btReceiver == null) {
      val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
          if (!sessionActive || intent == null) return
          when (intent.action) {
            AudioManager.ACTION_SCO_AUDIO_STATE_UPDATED -> {
              val state = intent.getIntExtra(
                AudioManager.EXTRA_SCO_AUDIO_STATE,
                AudioManager.SCO_AUDIO_STATE_DISCONNECTED
              )
              if (state == AudioManager.SCO_AUDIO_STATE_DISCONNECTED && lastSelectedType == "Bluetooth") {
                val hasBt = getCandidateCommunicationDevices().any { isBluetoothDeviceType(it.type) }
                if (!hasBt) {
                  val hasWired = getCandidateCommunicationDevices().any { isWiredDeviceType(it.type) }
                  val fallback = when {
                    hasWired -> "Headset"
                    preferSpeakerFallback -> "Speaker"
                    else -> "Phone"
                  }
                  applyRouteInternal(fallback, null)
                }
              }
              emitRoutesChanged()
            }
            BluetoothHeadset.ACTION_CONNECTION_STATE_CHANGED,
            BluetoothAdapter.ACTION_CONNECTION_STATE_CHANGED -> {
              mainHandler.postDelayed({
                if (sessionActive) emitRoutesChanged()
              }, 250L)
            }
          }
        }
      }
      val filter = IntentFilter().apply {
        addAction(AudioManager.ACTION_SCO_AUDIO_STATE_UPDATED)
        addAction(BluetoothHeadset.ACTION_CONNECTION_STATE_CHANGED)
        addAction(BluetoothAdapter.ACTION_CONNECTION_STATE_CHANGED)
      }
      btReceiver = receiver
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          reactContext.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
          reactContext.registerReceiver(receiver, filter)
        }
      } catch (_: Throwable) {}
    }
  }

  private fun unregisterObservers() {
    deviceCallback?.let {
      try {
        audioManager.unregisterAudioDeviceCallback(it)
      } catch (_: Throwable) {}
    }
    deviceCallback = null

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      (commDeviceListener as? AudioManager.OnCommunicationDeviceChangedListener)?.let {
        try {
          audioManager.removeOnCommunicationDeviceChangedListener(it)
        } catch (_: Throwable) {}
      }
    }
    commDeviceListener = null

    btReceiver?.let {
      try {
        reactContext.unregisterReceiver(it)
      } catch (_: Throwable) {}
    }
    btReceiver = null
  }

  @ReactMethod
  fun updateCallForegroundMetadata(callId: String?, callerName: String?, isVideo: Boolean) {
    mainHandler.post {
      if (!callId.isNullOrBlank()) currentCallId = callId.trim().lowercase()
      if (!callerName.isNullOrBlank()) currentCallerName = callerName.trim()
      currentIsVideo = isVideo
      if (sessionActive) {
        HeyvoCallForegroundService.start(
          reactContext.applicationContext,
          currentCallId,
          currentCallerName,
          isVideo
        )
      }
    }
  }

  @ReactMethod
  fun startAudioSession(preferSpeaker: Boolean, isVideo: Boolean, promise: Promise) {
    mainHandler.post {
      try {
        sessionActive = true
        preferSpeakerFallback = preferSpeaker
        currentIsVideo = isVideo
        stopRingbackToneInternal()
        HeyvoIncomingCallModule.stopIncomingRingtone()
        requestCallAudioFocus()
        try {
          audioManager.isMicrophoneMute = false
        } catch (_: Throwable) {}
        audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
        registerObservers()
        HeyvoCallForegroundService.start(
          reactContext.applicationContext,
          currentCallId,
          currentCallerName,
          isVideo
        )

        val devices = getCandidateCommunicationDevices()
        val hasBt = devices.any { isBluetoothDeviceType(it.type) }
        val hasWired = devices.any { isWiredDeviceType(it.type) }

        val initialType = when {
          hasBt -> "Bluetooth"
          hasWired -> "Headset"
          preferSpeaker -> "Speaker"
          else -> "Phone"
        }

        val targetRoute = if (hasExplicitUserSelection && lastSelectedType != null) {
          lastSelectedType!!
        } else {
          initialType
        }
        applyRouteInternal(targetRoute, null)
        scheduleRouteStabilizer()
        val payload = buildRoutesPayload()
        emitRoutesChanged()
        promise.resolve(payload)
      } catch (t: Throwable) {
        promise.reject("AUDIO_SESSION_START_FAILED", t)
      }
    }
  }

  @ReactMethod
  fun stopAudioSession(promise: Promise) {
    mainHandler.post {
      try {
        sessionActive = false
        hasExplicitUserSelection = false
        lastSelectedType = null
        currentCallId = null
        currentCallerName = null
        currentIsVideo = false
        cancelRouteStabilizer()
        stopRingbackToneInternal()
        abandonCallAudioFocus()
        unregisterObservers()
        HeyvoCallForegroundService.stop(reactContext.applicationContext)
        try {
          audioManager.isMicrophoneMute = false
        } catch (_: Throwable) {}
        try {
          @Suppress("DEPRECATION")
          audioManager.stopBluetoothSco()
          @Suppress("DEPRECATION")
          audioManager.isBluetoothScoOn = false
          @Suppress("DEPRECATION")
          audioManager.isSpeakerphoneOn = false
        } catch (_: Throwable) {}
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          try {
            audioManager.clearCommunicationDevice()
          } catch (_: Throwable) {}
        }
        try {
          audioManager.mode = AudioManager.MODE_NORMAL
        } catch (_: Throwable) {}
        promise.resolve(true)
      } catch (t: Throwable) {
        promise.reject("AUDIO_SESSION_STOP_FAILED", t)
      }
    }
  }

  @ReactMethod
  fun getAudioRoutes(promise: Promise) {
    mainHandler.post {
      try {
        promise.resolve(buildRoutesPayload())
      } catch (t: Throwable) {
        promise.reject("AUDIO_ROUTES_FAILED", t)
      }
    }
  }

  @ReactMethod
  fun selectAudioRoute(routeType: String, deviceId: String?, promise: Promise) {
    mainHandler.post {
      try {
        hasExplicitUserSelection = true
        val normalized = when {
          routeType.equals("Bluetooth", ignoreCase = true) -> "Bluetooth"
          routeType.equals("Headset", ignoreCase = true) ||
            routeType.equals("Wired", ignoreCase = true) -> "Headset"
          routeType.equals("Speaker", ignoreCase = true) ||
            routeType.equals("Speakerphone", ignoreCase = true) -> "Speaker"
          else -> "Phone"
        }
        if (normalized == "Speaker" || normalized == "Phone") {
          preferSpeakerFallback = (normalized == "Speaker")
        }
        val ok = applyRouteInternal(normalized, deviceId)
        val payload = buildRoutesPayload()
        payload.putBoolean("selected", ok)
        emitRoutesChanged()
        promise.resolve(payload)
      } catch (t: Throwable) {
        promise.reject("SELECT_AUDIO_ROUTE_FAILED", t)
      }
    }
  }

  @ReactMethod
  fun startRingbackTone(promise: Promise) {
    mainHandler.post {
      try {
        synchronized(ringbackLock) {
          if (ringbackTrack != null) {
            promise.resolve(true)
            return@post
          }
          if (audioManager.ringerMode == AudioManager.RINGER_MODE_SILENT) {
            promise.resolve(false)
            return@post
          }
          if (audioManager.mode != AudioManager.MODE_IN_COMMUNICATION) {
            audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
          }
          val pcm = buildRingbackPcm16()
          val bufferBytes = pcm.size * 2
          val track = AudioTrack.Builder()
            .setAudioAttributes(
              AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build()
            )
            .setAudioFormat(
              AudioFormat.Builder()
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setSampleRate(16000)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                .build()
            )
            .setBufferSizeInBytes(bufferBytes)
            .setTransferMode(AudioTrack.MODE_STATIC)
            .build()
          track.write(pcm, 0, pcm.size)
          track.setLoopPoints(0, pcm.size, -1)
          track.play()
          ringbackTrack = track
        }
        promise.resolve(true)
      } catch (_: Throwable) {
        stopRingbackToneInternal()
        promise.resolve(false)
      }
    }
  }

  @ReactMethod
  fun stopRingbackTone(promise: Promise) {
    mainHandler.post {
      stopRingbackToneInternal()
      promise.resolve(true)
    }
  }
}
