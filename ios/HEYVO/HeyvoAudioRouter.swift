import AVFoundation
import Foundation
import React

@objc(HeyvoAudioRouter)
final class HeyvoAudioRouter: RCTEventEmitter {
  private var hasListeners = false
  private var sessionActive = false
  private var currentIsVideo = false
  private var preferSpeakerFallback = false
  private var lastSelectedType: String?
  private var routeObserver: NSObjectProtocol?
  private var interruptionObserver: NSObjectProtocol?
  private var voipTokenObserver: NSObjectProtocol?
  private var ringbackPlayer: AVAudioPlayer?
  private var incomingRingtonePlayer: AVAudioPlayer?

  @objc
  override static func requiresMainQueueSetup() -> Bool {
    true
  }

  override func supportedEvents() -> [String]! {
    ["HeyvoAudioRoutesChanged", "HeyvoVoipTokenUpdated"]
  }

  override func startObserving() {
    hasListeners = true
    if voipTokenObserver == nil {
      voipTokenObserver = NotificationCenter.default.addObserver(
        forName: Notification.Name("HeyvoVoipTokenUpdated"),
        object: nil,
        queue: .main
      ) { [weak self] note in
        guard let self, self.hasListeners else { return }
        if let token = note.userInfo?["token"] as? String, !token.isEmpty {
          self.sendEvent(withName: "HeyvoVoipTokenUpdated", body: ["token": token])
        }
      }
    }
  }

  override func stopObserving() {
    hasListeners = false
    if let voipTokenObserver {
      NotificationCenter.default.removeObserver(voipTokenObserver)
      self.voipTokenObserver = nil
    }
  }

  deinit {
    unregisterObservers()
    if let voipTokenObserver {
      NotificationCenter.default.removeObserver(voipTokenObserver)
    }
    ringbackPlayer?.stop()
    incomingRingtonePlayer?.stop()
  }

  private func buildDualToneWav(freq1: Double, freq2: Double, toneSeconds: Double, totalSeconds: Double, amplitude: Double) -> Data {
    let sampleRate = 16000
    let totalSamples = Int(Double(sampleRate) * totalSeconds)
    let toneSamples = Int(Double(sampleRate) * toneSeconds)
    let fadeSamples = Int(Double(sampleRate) * 0.03)
    let dataBytes = totalSamples * 2
    var wav = Data(capacity: 44 + dataBytes)

    func appendUInt32(_ v: UInt32) {
      var le = v.littleEndian
      wav.append(Data(bytes: &le, count: 4))
    }
    func appendUInt16(_ v: UInt16) {
      var le = v.littleEndian
      wav.append(Data(bytes: &le, count: 2))
    }

    wav.append(contentsOf: "RIFF".utf8)
    appendUInt32(UInt32(36 + dataBytes))
    wav.append(contentsOf: "WAVEfmt ".utf8)
    appendUInt32(16)
    appendUInt16(1) // PCM
    appendUInt16(1) // Mono
    appendUInt32(UInt32(sampleRate))
    appendUInt32(UInt32(sampleRate * 2))
    appendUInt16(2)
    appendUInt16(16)
    wav.append(contentsOf: "data".utf8)
    appendUInt32(UInt32(dataBytes))

    let twoPi = 2.0 * Double.pi
    for i in 0..<totalSamples {
      var sampleInt: Int16 = 0
      if i < toneSamples {
        let env: Double
        if i < fadeSamples {
          env = Double(i) / Double(max(1, fadeSamples))
        } else if i > toneSamples - fadeSamples {
          env = Double(toneSamples - i) / Double(max(1, fadeSamples))
        } else {
          env = 1.0
        }
        let t = Double(i) / Double(sampleRate)
        let v = 0.5 * (sin(twoPi * freq1 * t) + sin(twoPi * freq2 * t))
        let scaled = max(-32767.0, min(32767.0, v * env * amplitude))
        sampleInt = Int16(scaled)
      }
      var leSample = sampleInt.littleEndian
      wav.append(Data(bytes: &leSample, count: 2))
    }
    return wav
  }

  private func isBluetoothInputPort(_ type: AVAudioSession.Port) -> Bool {
    if #available(iOS 14.0, *) {
      if type == .bluetoothHFP || type == .bluetoothLE || type == .carAudio {
        return true
      }
    } else if type == .bluetoothHFP || type == .carAudio {
      return true
    }
    return false
  }

  private func isBluetoothOutputPort(_ type: AVAudioSession.Port) -> Bool {
    if #available(iOS 14.0, *) {
      if type == .bluetoothHFP || type == .bluetoothA2DP || type == .bluetoothLE || type == .carAudio {
        return true
      }
    } else if type == .bluetoothHFP || type == .bluetoothA2DP || type == .carAudio {
      return true
    }
    return false
  }

  private func isWiredInputPort(_ type: AVAudioSession.Port) -> Bool {
    type == .headsetMic || type == .usbAudio || type == .lineIn
  }

  private func isWiredOutputPort(_ type: AVAudioSession.Port) -> Bool {
    type == .headphones || type == .usbAudio || type == .lineOut
  }

  private func configureSessionCategory(isVideo: Bool, defaultSpeaker: Bool = false) throws {
    let session = AVAudioSession.sharedInstance()
    let mode: AVAudioSession.Mode = isVideo ? .videoChat : .voiceChat
    // Use HFP (.allowBluetooth) for two-way VoIP microphone + audio; avoid .allowBluetoothA2DP
    // so iOS does not switch to output-only A2DP and mute the Bluetooth microphone.
    var options: AVAudioSession.CategoryOptions = [.allowBluetooth]
    if defaultSpeaker {
      options.insert(.defaultToSpeaker)
    }
    try session.setCategory(.playAndRecord, mode: mode, options: options)
    try session.setActive(true)
  }

  private func applyRouteInternal(routeType: String, deviceId: String?) -> Bool {
    let session = AVAudioSession.sharedInstance()
    let inputs = session.availableInputs ?? []

    do {
      try configureSessionCategory(isVideo: currentIsVideo, defaultSpeaker: routeType == "Speaker")
    } catch {
      // Keep going if active call already holds category lock (e.g. CallKit)
    }

    do {
      switch routeType {
      case "Speaker":
        if let builtIn = inputs.first(where: { $0.portType == .builtInMic }) {
          try? session.setPreferredInput(builtIn)
        }
        try session.overrideOutputAudioPort(.speaker)
        lastSelectedType = "Speaker"
        return true

      case "Bluetooth":
        try session.overrideOutputAudioPort(.none)
        let target = inputs.first(where: { port in
          guard isBluetoothInputPort(port.portType) else { return false }
          if let deviceId, !deviceId.isEmpty {
            return port.uid == deviceId
          }
          return true
        }) ?? inputs.first(where: { isBluetoothInputPort($0.portType) })
        if let target {
          try session.setPreferredInput(target)
          lastSelectedType = "Bluetooth"
          return true
        }
        return false

      case "Headset":
        try session.overrideOutputAudioPort(.none)
        let target = inputs.first(where: { port in
          guard isWiredInputPort(port.portType) else { return false }
          if let deviceId, !deviceId.isEmpty {
            return port.uid == deviceId
          }
          return true
        }) ?? inputs.first(where: { isWiredInputPort($0.portType) })
        if let target {
          try session.setPreferredInput(target)
        }
        lastSelectedType = "Headset"
        return true

      default:
        try session.overrideOutputAudioPort(.none)
        if let builtIn = inputs.first(where: { $0.portType == .builtInMic }) {
          try session.setPreferredInput(builtIn)
        } else {
          try? session.setPreferredInput(nil)
        }
        lastSelectedType = "Phone"
        return true
      }
    } catch {
      return false
    }
  }

  private func buildRoutesPayload() -> [String: Any] {
    let session = AVAudioSession.sharedInstance()
    let inputs = session.availableInputs ?? []
    let currentOutputs = session.currentRoute.outputs
    let currentInputs = session.currentRoute.inputs

    let activeOutput = currentOutputs.first
    let activeInput = currentInputs.first

    var activeType = "Phone"
    var activeName = "iPhone Earpiece"
    var activeBtUid: String?

    if let out = activeOutput {
      if out.portType == .builtInSpeaker {
        activeType = "Speaker"
        activeName = "Speaker"
      } else if isBluetoothOutputPort(out.portType) {
        activeType = "Bluetooth"
        activeName = out.portName
        activeBtUid = out.uid
      } else if isWiredOutputPort(out.portType) {
        activeType = "Headset"
        activeName = out.portName
      } else {
        activeType = "Phone"
        activeName = "iPhone Earpiece"
      }
    } else if let inp = activeInput, isBluetoothInputPort(inp.portType) {
      activeType = "Bluetooth"
      activeName = inp.portName
      activeBtUid = inp.uid
    }

    var routes: [[String: Any]] = []
    var seenKeys = Set<String>()

    // 1. Bluetooth inputs (and A2DP/BLE outputs if input absent)
    for port in inputs where isBluetoothInputPort(port.portType) {
      let key = "bt:\(port.uid)"
      if seenKeys.contains(key) { continue }
      seenKeys.insert(key)
      let isSelected = activeType == "Bluetooth" && (activeBtUid == nil || activeBtUid == port.uid || activeName == port.portName)
      routes.append([
        "id": port.uid,
        "name": port.portName,
        "type": "Bluetooth",
        "selected": isSelected,
      ])
    }

    for out in currentOutputs where isBluetoothOutputPort(out.portType) {
      let existsByName = routes.contains { ($0["name"] as? String) == out.portName }
      if !existsByName {
        routes.append([
          "id": out.uid,
          "name": out.portName,
          "type": "Bluetooth",
          "selected": activeType == "Bluetooth",
        ])
      }
    }

    // 2. Wired headsets / USB audio
    for port in inputs where isWiredInputPort(port.portType) {
      let key = "wired:\(port.uid)"
      if seenKeys.contains(key) { continue }
      seenKeys.insert(key)
      routes.append([
        "id": port.uid,
        "name": port.portName,
        "type": "Headset",
        "selected": activeType == "Headset",
      ])
    }

    for out in currentOutputs where isWiredOutputPort(out.portType) {
      let hasWired = routes.contains { ($0["type"] as? String) == "Headset" }
      if !hasWired {
        routes.append([
          "id": out.uid,
          "name": out.portName,
          "type": "Headset",
          "selected": activeType == "Headset",
        ])
      }
    }

    // 3. Phone Earpiece
    routes.append([
      "id": "ios:earpiece",
      "name": "iPhone Earpiece",
      "type": "Phone",
      "selected": activeType == "Phone",
    ])

    // 4. Built-in Speaker
    routes.append([
      "id": "ios:speaker",
      "name": "Speaker",
      "type": "Speaker",
      "selected": activeType == "Speaker",
    ])

    return [
      "activeType": activeType,
      "activeName": activeName,
      "routes": routes,
    ]
  }

  private func emitRoutesChanged() {
    guard hasListeners else { return }
    sendEvent(withName: "HeyvoAudioRoutesChanged", body: buildRoutesPayload())
  }

  private func registerObservers() {
    let center = NotificationCenter.default
    if routeObserver == nil {
      routeObserver = center.addObserver(
        forName: AVAudioSession.routeChangeNotification,
        object: AVAudioSession.sharedInstance(),
        queue: .main
      ) { [weak self] notification in
        self?.handleRouteChange(notification)
      }
    }
    if interruptionObserver == nil {
      interruptionObserver = center.addObserver(
        forName: AVAudioSession.interruptionNotification,
        object: AVAudioSession.sharedInstance(),
        queue: .main
      ) { [weak self] notification in
        self?.handleInterruption(notification)
      }
    }
  }

  private func unregisterObservers() {
    let center = NotificationCenter.default
    if let routeObserver {
      center.removeObserver(routeObserver)
      self.routeObserver = nil
    }
    if let interruptionObserver {
      center.removeObserver(interruptionObserver)
      self.interruptionObserver = nil
    }
  }

  private func handleRouteChange(_ notification: Notification) {
    guard sessionActive else { return }
    let reasonValue = notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
    let reason = reasonValue.flatMap(AVAudioSession.RouteChangeReason.init(rawValue:))
    let inputs = AVAudioSession.sharedInstance().availableInputs ?? []
    let hasBt = inputs.contains { isBluetoothInputPort($0.portType) }
    let hasWired = inputs.contains { isWiredInputPort($0.portType) }

    if reason == .newDeviceAvailable {
      if hasBt {
        _ = applyRouteInternal(routeType: "Bluetooth", deviceId: nil)
      } else if hasWired && lastSelectedType != "Bluetooth" {
        _ = applyRouteInternal(routeType: "Headset", deviceId: nil)
      }
    } else if reason == .oldDeviceUnavailable {
      if lastSelectedType == "Bluetooth" && !hasBt {
        let fallback = hasWired ? "Headset" : (preferSpeakerFallback ? "Speaker" : "Phone")
        _ = applyRouteInternal(routeType: fallback, deviceId: nil)
      } else if lastSelectedType == "Headset" && !hasWired {
        let fallback = hasBt ? "Bluetooth" : (preferSpeakerFallback ? "Speaker" : "Phone")
        _ = applyRouteInternal(routeType: fallback, deviceId: nil)
      }
    }

    emitRoutesChanged()
  }

  private func handleInterruption(_ notification: Notification) {
    guard sessionActive else { return }
    guard
      let rawType = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
      let type = AVAudioSession.InterruptionType(rawValue: rawType)
    else {
      return
    }

    if type == .ended {
      try? configureSessionCategory(isVideo: currentIsVideo)
      HeyvoSetWebRtcAudioActive(true)
      if let target = lastSelectedType {
        _ = applyRouteInternal(routeType: target, deviceId: nil)
      }
      emitRoutesChanged()
    }
  }

  @objc
  func startAudioSession(
    _ preferSpeaker: Bool,
    isVideo: Bool,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async { [weak self] in
      guard let self else {
        resolve([:])
        return
      }
      self.sessionActive = true
      self.currentIsVideo = isVideo
      self.preferSpeakerFallback = preferSpeaker
      self.ringbackPlayer?.stop()
      self.ringbackPlayer = nil
      self.incomingRingtonePlayer?.stop()
      self.incomingRingtonePlayer = nil
      self.registerObservers()

      HeyvoConfigureWebRtcManualAudio(true)
      do {
        try self.configureSessionCategory(isVideo: isVideo)
      } catch {
        // Ignore transient session activation failures under CallKit
      }
      HeyvoSetWebRtcAudioActive(true)

      let inputs = AVAudioSession.sharedInstance().availableInputs ?? []
      let hasBt = inputs.contains { self.isBluetoothInputPort($0.portType) }
      let hasWired = inputs.contains { self.isWiredInputPort($0.portType) }

      let initialRoute: String
      if hasBt {
        initialRoute = "Bluetooth"
      } else if hasWired {
        initialRoute = "Headset"
      } else if preferSpeaker {
        initialRoute = "Speaker"
      } else {
        initialRoute = "Phone"
      }

      _ = self.applyRouteInternal(routeType: initialRoute, deviceId: nil)
      let payload = self.buildRoutesPayload()
      self.emitRoutesChanged()
      resolve(payload)
    }
  }

  @objc
  func stopAudioSession(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async { [weak self] in
      guard let self else {
        resolve(true)
        return
      }
      self.sessionActive = false
      self.lastSelectedType = nil
      self.ringbackPlayer?.stop()
      self.ringbackPlayer = nil
      self.incomingRingtonePlayer?.stop()
      self.incomingRingtonePlayer = nil
      self.unregisterObservers()
      HeyvoSetWebRtcAudioActive(false)
      let session = AVAudioSession.sharedInstance()
      try? session.overrideOutputAudioPort(.none)
      try? session.setPreferredInput(nil)
      try? session.setActive(false, options: [.notifyOthersOnDeactivation])
      resolve(true)
    }
  }

  @objc
  func getAudioRoutes(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async { [weak self] in
      guard let self else {
        resolve(["routes": []])
        return
      }
      resolve(self.buildRoutesPayload())
    }
  }

  @objc
  func selectAudioRoute(
    _ routeType: String,
    deviceId: String?,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async { [weak self] in
      guard let self else {
        resolve(["selected": false, "routes": []])
        return
      }
      self.sessionActive = true
      let lowered = routeType.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
      let normalized: String
      if lowered == "bluetooth" {
        normalized = "Bluetooth"
      } else if lowered == "headset" || lowered == "wired" || lowered == "headphones" {
        normalized = "Headset"
      } else if lowered == "speaker" || lowered == "speakerphone" {
        normalized = "Speaker"
        self.preferSpeakerFallback = true
      } else {
        normalized = "Phone"
        self.preferSpeakerFallback = false
      }

      let ok = self.applyRouteInternal(routeType: normalized, deviceId: deviceId)
      var payload = self.buildRoutesPayload()
      payload["selected"] = ok
      self.emitRoutesChanged()
      resolve(payload)
    }
  }

  @objc
  func setWebRtcAudioActive(_ active: Bool) {
    DispatchQueue.main.async {
      HeyvoConfigureWebRtcManualAudio(true)
      HeyvoSetWebRtcAudioActive(active)
    }
  }

  @objc
  func syncAuthContext(
    _ apiBaseUrl: String?,
    accessToken: String?
  ) {
    let defaults = UserDefaults.standard
    if let base = apiBaseUrl?.trimmingCharacters(in: .whitespacesAndNewlines), !base.isEmpty {
      defaults.set(base, forKey: "heyvo_native_api_base")
    } else {
      defaults.removeObject(forKey: "heyvo_native_api_base")
    }
    if let token = accessToken?.trimmingCharacters(in: .whitespacesAndNewlines), !token.isEmpty {
      defaults.set(token, forKey: "heyvo_native_access_token")
    } else {
      defaults.removeObject(forKey: "heyvo_native_access_token")
    }
  }

  @objc
  func startRingbackTone(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async { [weak self] in
      guard let self else {
        resolve(false)
        return
      }
      if self.ringbackPlayer?.isPlaying == true {
        resolve(true)
        return
      }
      let useSpeaker = self.lastSelectedType == "Speaker" || (self.lastSelectedType == nil && self.preferSpeakerFallback)
      do {
        try self.configureSessionCategory(isVideo: self.currentIsVideo, defaultSpeaker: useSpeaker)
      } catch {
        // Ignore if session already active
      }
      let wav = self.buildDualToneWav(freq1: 440.0, freq2: 480.0, toneSeconds: 1.5, totalSeconds: 4.0, amplitude: 3800.0)
      do {
        let player = try AVAudioPlayer(data: wav)
        player.numberOfLoops = -1
        player.volume = 0.65
        player.prepareToPlay()
        player.play()
        self.ringbackPlayer = player
        resolve(true)
      } catch {
        resolve(false)
      }
    }
  }

  @objc
  func stopRingbackTone(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async { [weak self] in
      self?.ringbackPlayer?.stop()
      self?.ringbackPlayer = nil
      resolve(true)
    }
  }

  @objc
  func startIncomingRingtone(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async { [weak self] in
      guard let self else {
        resolve(false)
        return
      }
      if self.incomingRingtonePlayer?.isPlaying == true {
        resolve(true)
        return
      }
      let session = AVAudioSession.sharedInstance()
      try? session.setCategory(.ambient, options: [.mixWithOthers])
      try? session.setActive(true)
      let wav = self.buildDualToneWav(freq1: 523.25, freq2: 659.25, toneSeconds: 0.9, totalSeconds: 2.6, amplitude: 5200.0)
      do {
        let player = try AVAudioPlayer(data: wav)
        player.numberOfLoops = -1
        player.volume = 0.85
        player.prepareToPlay()
        player.play()
        self.incomingRingtonePlayer = player
        resolve(true)
      } catch {
        resolve(false)
      }
    }
  }

  @objc
  func stopIncomingRingtone(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async { [weak self] in
      self?.incomingRingtonePlayer?.stop()
      self?.incomingRingtonePlayer = nil
      resolve(true)
    }
  }
}
