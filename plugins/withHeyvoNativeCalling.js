/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Native Calling, PushKit & ConnectionService Config Plugin.
 */
const fs = require('node:fs');
const path = require('node:path');
const {
  withAndroidManifest,
  withAppDelegate,
  withDangerousMod,
  withEntitlementsPlist,
  withInfoPlist,
  withMainApplication,
} = require('expo/config-plugins');

const ANDROID_REQUIRED_PERMISSIONS = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.CAMERA',
  'android.permission.RECORD_AUDIO',
  'android.permission.MODIFY_AUDIO_SETTINGS',
  'android.permission.BLUETOOTH',
  'android.permission.BLUETOOTH_CONNECT',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_PHONE_CALL',
  'android.permission.FOREGROUND_SERVICE_MICROPHONE',
  'android.permission.FOREGROUND_SERVICE_CAMERA',
  'android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION',
  'android.permission.MANAGE_OWN_CALLS',
  'android.permission.READ_PHONE_NUMBERS',
  'android.permission.USE_FULL_SCREEN_INTENT',
  'android.permission.WAKE_LOCK',
  'android.permission.VIBRATE',
];

function ensureAndroidPermission(manifest, permissionName) {
  const list = manifest['uses-permission'] || [];
  if (!list.some((item) => item.$ && item.$['android:name'] === permissionName)) {
    list.push({ $: { 'android:name': permissionName } });
  }
  manifest['uses-permission'] = list;
}

module.exports = function withHeyvoNativeCalling(config, options = {}) {
  config = withInfoPlist(config, (cfg) => {
    const modes = new Set(cfg.modResults.UIBackgroundModes || []);
    modes.add('audio');
    modes.add('voip');
    modes.add('remote-notification');
    cfg.modResults.UIBackgroundModes = Array.from(modes);
    cfg.modResults.ITSAppUsesNonExemptEncryption = false;
    cfg.modResults.RTCAppGroupIdentifier = 'group.com.heyvo.app';
    cfg.modResults.RTCScreenSharingExtension = 'com.heyvo.app.BroadcastExtension';
    return cfg;
  });

  config = withEntitlementsPlist(config, (cfg) => {
    const requestedEnv = options.apnsEnvironment || process.env.EXPO_PUBLIC_APNS_ENV;
    if (requestedEnv === 'production' || requestedEnv === 'development') {
      cfg.modResults['aps-environment'] = requestedEnv;
    } else if (!cfg.modResults['aps-environment']) {
      cfg.modResults['aps-environment'] = 'development';
    }
    const groups = new Set(cfg.modResults['com.apple.security.application-groups'] || []);
    groups.add('group.com.heyvo.app');
    cfg.modResults['com.apple.security.application-groups'] = Array.from(groups);
    return cfg;
  });

  if (typeof withMainApplication === 'function') {
    config = withMainApplication(config, (cfg) => {
      let src = cfg.modResults.contents || '';
      if (!src.includes('WebRTCModuleOptions')) {
        if (cfg.modResults.language === 'kt') {
          src = src.replace(
            'import expo.modules.ApplicationLifecycleDispatcher',
            'import com.oney.WebRTCModule.WebRTCModuleOptions\nimport expo.modules.ApplicationLifecycleDispatcher',
          );
          src = src.replace(
            'super.onCreate()',
            'super.onCreate()\n    WebRTCModuleOptions.getInstance().enableMediaProjectionService = true',
          );
        }
      }
      cfg.modResults.contents = src;
      return cfg;
    });
  }

  config = withAppDelegate(config, (cfg) => {
    if (cfg.modResults.language !== 'swift') return cfg;
    let src = cfg.modResults.contents;
    if (!src.includes('import PushKit')) {
      src = src.replace('import React', 'import PushKit\nimport React');
    }
    if (!src.includes('PKPushRegistryDelegate')) {
      src = src.replace(
        'ExpoReactNativeFactoryProvider {',
        'ExpoReactNativeFactoryProvider, PKPushRegistryDelegate {\n  var voipRegistry: PKPushRegistry?',
      );
      src = src.replace(
        'reactNativeFactory = factory',
        `reactNativeFactory = factory

    let registry = PKPushRegistry(queue: DispatchQueue.main)
    registry.delegate = self
    registry.desiredPushTypes = [.voIP]
    voipRegistry = registry`,
      );
      src = src.replace(
        'return super.application(application, didFinishLaunchingWithOptions: launchOptions)\n  }\n}',
        `return super.application(application, didFinishLaunchingWithOptions: launchOptions)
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
    let rawCallId = data["callId"] as? String
    let callUUID = rawCallId.flatMap { UUID(uuidString: $0)?.uuidString.lowercased() } ?? UUID().uuidString.lowercased()
    let callerName = (data["callerUsername"] as? String) ?? "HEYVO Caller"
    let callType = (data["callType"] as? String) ?? "audio"
    RNCallKeep.reportNewIncomingCall(
      callUUID,
      handle: callerName,
      handleType: "generic",
      hasVideo: callType == "video",
      localizedCallerName: "@\\(callerName)",
      supportsHolding: false,
      supportsDTMF: false,
      supportsGrouping: false,
      supportsUngrouping: false,
      fromPushKit: true,
      payload: data,
      withCompletionHandler: completion
    )
  }
}`,
      );
    }
    cfg.modResults.contents = src;
    return cfg;
  });

  config = withDangerousMod(config, [
    'ios',
    async (cfg) => {
      const iosRoot = cfg.modRequest.platformProjectRoot;
      const appName = cfg.modRequest.projectName || 'HEYVO';
      const bridgingPath = path.join(iosRoot, appName, `${appName}-Bridging-Header.h`);
      if (fs.existsSync(bridgingPath)) {
        const cur = fs.readFileSync(bridgingPath, 'utf8');
        if (!cur.includes('RNCallKeep.h')) {
          fs.writeFileSync(bridgingPath, `${cur.trimEnd()}\n#import <RNCallKeep/RNCallKeep.h>\n`);
        }
      }
      const scenePath = path.join(iosRoot, appName, 'SceneDelegate.swift');
      if (fs.existsSync(scenePath)) {
        const sceneSrc = fs.readFileSync(scenePath, 'utf8');
        if (!sceneSrc.includes('RNCallKeep.continueUserActivity')) {
          fs.writeFileSync(
            scenePath,
            sceneSrc.replace(
              '  // Extension point for config plugins.',
              `  override func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    _ = RNCallKeep.continueUserActivity(userActivity)
    super.scene(scene, continue: userActivity)
  }`,
            ),
          );
        }
      }
      return cfg;
    },
  ]);

  config = withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    for (const perm of ANDROID_REQUIRED_PERMISSIONS) {
      ensureAndroidPermission(manifest, perm);
    }

    const app = manifest.application?.[0];
    if (app) {
      app.$ = app.$ || {};
      app.$['android:networkSecurityConfig'] = '@xml/network_security_config';
      app.service = app.service || [];
      const hasCallKeepService = app.service.some(
        (s) => s.$ && s.$['android:name'] === 'io.wazo.callkeep.VoiceConnectionService',
      );
      if (!hasCallKeepService) {
        app.service.push({
          $: {
            'android:name': 'io.wazo.callkeep.VoiceConnectionService',
            'android:label': 'HEYVO',
            'android:permission': 'android.permission.BIND_TELECOM_CONNECTION_SERVICE',
            'android:foregroundServiceType': 'phoneCall|microphone|camera',
            'android:exported': 'true',
          },
          'intent-filter': [
            {
              action: [{ $: { 'android:name': 'android.telecom.ConnectionService' } }],
            },
          ],
        });
      }

      const hasCallForegroundService = app.service.some(
        (s) => s.$ && s.$['android:name'] === '.HeyvoCallForegroundService',
      );
      if (!hasCallForegroundService) {
        app.service.push({
          $: {
            'android:name': '.HeyvoCallForegroundService',
            'android:exported': 'false',
            'android:foregroundServiceType': 'microphone|camera|mediaPlayback',
          },
        });
      }

      const hasFcmCallService = app.service.some(
        (s) => s.$ && s.$['android:name'] === '.HeyvoFirebaseMessagingService',
      );
      if (!hasFcmCallService) {
        app.service.push({
          $: {
            'android:name': '.HeyvoFirebaseMessagingService',
            'android:exported': 'false',
          },
          'intent-filter': [
            {
              $: { 'android:priority': '10' },
              action: [{ $: { 'android:name': 'com.google.firebase.MESSAGING_EVENT' } }],
            },
          ],
        });
      }

      const mainActivity = app.activity?.find(
        (a) => a.$ && a.$['android:name'] === '.MainActivity',
      );
      if (mainActivity && mainActivity.$) {
        mainActivity.$['android:showWhenLocked'] = 'true';
        mainActivity.$['android:turnScreenOn'] = 'true';
        mainActivity.$['android:supportsPictureInPicture'] = 'true';
      }
    }

    return cfg;
  });

  config = withDangerousMod(config, [
    'android',
    async (cfg) => {
      const resXmlDir = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
      fs.mkdirSync(resXmlDir, { recursive: true });
      fs.writeFileSync(
        path.join(resXmlDir, 'network_security_config.xml'),
        `<?xml version="1.0" encoding="utf-8"?>\n<network-security-config>\n  <base-config cleartextTrafficPermitted="false" />\n  <domain-config cleartextTrafficPermitted="true">\n    <domain includeSubdomains="false">10.0.2.2</domain>\n    <domain includeSubdomains="false">127.0.0.1</domain>\n    <domain includeSubdomains="false">localhost</domain>\n  </domain-config>\n</network-security-config>\n`,
      );
      const proguardPath = path.join(cfg.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
      if (fs.existsSync(proguardPath)) {
        const current = fs.readFileSync(proguardPath, 'utf8');
        const marker = '# HEYVO native WebRTC and CallKeep release R8 rules';
        if (!current.includes(marker)) {
          const rules = [
            '',
            marker,
            '-dontwarn org.webrtc.Dav1dDecoder$Natives',
            '-dontwarn org.webrtc.**',
            '-keep class org.webrtc.** { *; }',
            '-keep class com.oney.WebRTCModule.** { *; }',
            '-keep class io.wazo.callkeep.** { *; }',
            '',
          ].join('\n');
          fs.writeFileSync(proguardPath, `${current.trimEnd()}\n${rules}`);
        }
      }
      return cfg;
    },
  ]);

  return config;
};
