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

  @objc
  override static func requiresMainQueueSetup() -> Bool {
    true
  }

  override func supportedEvents() -> [String]! {
    ["HeyvoAudioRoutesChanged"]
  }

  override func startObserving() {
    hasListeners = true
  }

  override func stopObserving() {
    hasListeners = false
  }

  deinit {
    unregisterObservers()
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

  private func configureSessionCategory(isVideo: Bool) throws {
    let session = AVAudioSession.sharedInstance()
    let mode: AVAudioSession.Mode = isVideo ? .videoChat : .voiceChat
    let options: AVAudioSession.CategoryOptions = [.allowBluetooth, .allowBluetoothA2DP]
    try session.setCategory(.playAndRecord, mode: mode, options: options)
    try session.setActive(true)
  }

  private func applyRouteInternal(routeType: String, deviceId: String?) -> Bool {
    let session = AVAudioSession.sharedInstance()
    let inputs = session.availableInputs ?? []

    do {
      try configureSessionCategory(isVideo: currentIsVideo)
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
      self.registerObservers()

      do {
        try self.configureSessionCategory(isVideo: isVideo)
      } catch {
        // Ignore transient session activation failures under CallKit
      }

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
      self.unregisterObservers()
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
}
