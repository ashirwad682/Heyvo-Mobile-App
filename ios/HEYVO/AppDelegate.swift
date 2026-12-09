internal import Expo
import PushKit
import React
import ReactAppDependencyProvider

@main
class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider, PKPushRegistryDelegate {
  var window: UIWindow?

  var reactNativeDelegate: ExpoReactNativeFactoryDelegate?
  var reactNativeFactory: RCTReactNativeFactory?
  var voipRegistry: PKPushRegistry?
  private var endedCallTimestamps: [String: TimeInterval] = [:]

  private func isCallEndedRecently(_ callId: String) -> Bool {
    let key = callId.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    guard let ts = endedCallTimestamps[key] else { return false }
    if Date().timeIntervalSince1970 - ts > 180.0 {
      endedCallTimestamps.removeValue(forKey: key)
      return false
    }
    return true
  }

  private func markCallEnded(_ callId: String) {
    let key = callId.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    guard !key.isEmpty else { return }
    endedCallTimestamps[key] = Date().timeIntervalSince1970
  }

  private func postCallSignalAsync(path: String, callId: String, reason: String? = nil) {
    let defaults = UserDefaults.standard
    guard
      let baseUrl = defaults.string(forKey: "heyvo_native_api_base")?.trimmingCharacters(in: .whitespacesAndNewlines).trimmingCharacters(in: CharacterSet(charactersIn: "/")),
      !baseUrl.isEmpty,
      let token = defaults.string(forKey: "heyvo_native_access_token")?.trimmingCharacters(in: .whitespacesAndNewlines),
      !token.isEmpty,
      let url = URL(string: "\(baseUrl)\(path)")
    else {
      return
    }

    var request = URLRequest(url: url, timeoutInterval: 8.0)
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")

    var payload: [String: String] = ["callId": callId]
    if let reason, !reason.isEmpty {
      payload["reason"] = reason
    }
    request.httpBody = try? JSONSerialization.data(withJSONObject: payload, options: [])
    URLSession.shared.dataTask(with: request).resume()
  }

  public override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    let delegate = ReactNativeDelegate()
    let factory = ExpoReactNativeFactory(delegate: delegate)
    delegate.dependencyProvider = RCTAppDependencyProvider()

    reactNativeDelegate = delegate
    reactNativeFactory = factory

    // Ensure CallKit provider defaults exist and WebRTC respects manual CallKit/AudioRouter activation.
    HeyvoConfigureWebRtcManualAudio(true)
    if UserDefaults.standard.dictionary(forKey: "RNCallKeepSettings") == nil {
      UserDefaults.standard.set([
        "appName": "HEYVO",
        "supportsVideo": true,
        "handleType": "generic",
        "maximumCallGroups": "1",
        "maximumCallsPerCallGroup": "1",
        "includesCallsInRecents": false,
      ], forKey: "RNCallKeepSettings")
    }

    let registry = PKPushRegistry(queue: DispatchQueue.main)
    registry.delegate = self
    registry.desiredPushTypes = [.voIP]
    voipRegistry = registry

    // The window is created and React Native is started by `SceneDelegate` under the
    // scene-based life cycle (required by the iOS 27 SDK).
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  public func pushRegistry(
    _ registry: PKPushRegistry,
    didUpdate pushCredentials: PKPushCredentials,
    for type: PKPushType
  ) {
    guard type == .voIP else { return }
    let hexToken = pushCredentials.token.map { String(format: "%02x", $0) }.joined()
    UserDefaults.standard.set(hexToken, forKey: "heyvo_apns_voip_token")
    NotificationCenter.default.post(
      name: Notification.Name("HeyvoVoipTokenUpdated"),
      object: nil,
      userInfo: ["token": hexToken]
    )
  }

  public func pushRegistry(
    _ registry: PKPushRegistry,
    didReceiveIncomingPushWith payload: PKPushPayload,
    for type: PKPushType,
    completion: @escaping () -> Void
  ) {
    guard type == .voIP else {
      completion()
      return
    }
    let data = payload.dictionaryPayload
    let rawType = (data["type"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
    let rawCallId = data["callId"] as? String
    let callUUID = rawCallId.flatMap { UUID(uuidString: $0)?.uuidString.lowercased() } ?? UUID().uuidString.lowercased()

    if rawType == "call_ended" || isCallEndedRecently(callUUID) {
      markCallEnded(callUUID)
      RNCallKeep.endCall(withUUID: callUUID, reason: 2)
      completion()
      return
    }

    let rawDisplay = (data["callerDisplayName"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
    let rawUsername = (data["callerUsername"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
    let callerLabel = (rawDisplay?.isEmpty == false ? rawDisplay : rawUsername) ?? "HEYVO Caller"
    let localizedName = (rawUsername?.isEmpty == false && rawDisplay != rawUsername)
      ? "\(callerLabel) (@\(rawUsername!))"
      : (rawUsername?.isEmpty == false ? "@\(rawUsername!)" : callerLabel)
    let callType = (data["callType"] as? String) ?? "audio"
    let hasVideo = callType == "video"

    postCallSignalAsync(path: "/calls/ringing", callId: callUUID)

    RNCallKeep.reportNewIncomingCall(
      callUUID,
      handle: rawUsername ?? callerLabel,
      handleType: "generic",
      hasVideo: hasVideo,
      localizedCallerName: localizedName,
      supportsHolding: false,
      supportsDTMF: false,
      supportsGrouping: false,
      supportsUngrouping: false,
      fromPushKit: true,
      payload: data,
      withCompletionHandler: completion
    )
  }

  public override func application(
    _ application: UIApplication,
    didReceiveRemoteNotification userInfo: [AnyHashable: Any],
    fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void
  ) {
    let rawType = (userInfo["type"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
    if rawType == "call_ended", let rawCallId = userInfo["callId"] as? String,
       let callUUID = UUID(uuidString: rawCallId)?.uuidString.lowercased() {
      markCallEnded(callUUID)
      RNCallKeep.endCall(withUUID: callUUID, reason: 2)
    }
    super.application(
      application,
      didReceiveRemoteNotification: userInfo,
      fetchCompletionHandler: completionHandler
    )
  }

  public func pushRegistry(
    _ registry: PKPushRegistry,
    didInvalidatePushTokenFor type: PKPushType
  ) {
    guard type == .voIP else { return }
    UserDefaults.standard.removeObject(forKey: "heyvo_apns_voip_token")
  }
}

class ReactNativeDelegate: ExpoReactNativeFactoryDelegate {
  // Extension point for config-plugins

  override func sourceURL(for bridge: RCTBridge) -> URL? {
    // needed to return the correct URL for expo-dev-client.
    bridge.bundleURL ?? bundleURL()
  }

  override func bundleURL() -> URL? {
#if DEBUG
    return RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: ".expo/.virtual-metro-entry")
#else
    return Bundle.main.url(forResource: "main", withExtension: "jsbundle")
#endif
  }
}
