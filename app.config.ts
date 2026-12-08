/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { ConfigContext, ExpoConfig } from 'expo/config';

const googleServicesPath = path.resolve(__dirname, 'google-services.json');
const iosGoogleServicePath = path.resolve(__dirname, 'GoogleService-Info.plist');

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'HEYVO',
  slug: 'heyvo',
  version: '2.5.0',
  orientation: 'default',
  scheme: 'heyvo',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  ios: {
    supportsTablet: true,
    bundleIdentifier: 'com.heyvo.app',
    buildNumber: '13',
    deploymentTarget: '16.4',
    ...(fs.existsSync(iosGoogleServicePath)
      ? { googleServicesFile: './GoogleService-Info.plist' }
      : {}),
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      NSCameraUsageDescription:
        'HEYVO uses your camera for encrypted video calls and sending encrypted photo/video messages.',
      NSMicrophoneUsageDescription:
        'HEYVO uses your microphone for encrypted audio and video calls and voice notes.',
      NSPhotoLibraryUsageDescription:
        'HEYVO accesses photos and videos you select to encrypt and share with your contacts.',
      NSPhotoLibraryAddUsageDescription:
        'HEYVO saves decrypted photos or videos you choose to export to your photo library.',
      NSContactsUsageDescription:
        'Optional: find contacts who already use HEYVO when you choose to search from your address book.',
      UIBackgroundModes: ['audio', 'voip', 'remote-notification'],
    },
  },
  android: {
    package: 'com.heyvo.app',
    versionCode: 13,
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#2B7FFF',
    },
    ...(fs.existsSync(googleServicesPath)
      ? { googleServicesFile: './google-services.json' }
      : {}),
    permissions: [
      'android.permission.CAMERA',
      'android.permission.RECORD_AUDIO',
      'android.permission.MODIFY_AUDIO_SETTINGS',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_PHONE_CALL',
      'android.permission.FOREGROUND_SERVICE_MICROPHONE',
      'android.permission.FOREGROUND_SERVICE_CAMERA',
      'android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION',
      'android.permission.MANAGE_OWN_CALLS',
      'android.permission.READ_PHONE_NUMBERS',
      'android.permission.USE_FULL_SCREEN_INTENT',
      'android.permission.BLUETOOTH_CONNECT',
      'android.permission.REQUEST_INSTALL_PACKAGES',
    ],
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: false,
        data: [
          {
            scheme: 'heyvo',
          },
        ],
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
  },
  plugins: [
    'expo-router',
    [
      'expo-splash-screen',
      {
        backgroundColor: '#F8FAFC',
        image: './assets/splash-icon.png',
        imageWidth: 160,
        dark: {
          backgroundColor: '#070B14',
          image: './assets/splash-icon.png',
        },
      },
    ],
    [
      'expo-notifications',
      {
        icon: './assets/notification-icon.png',
        color: '#2B7FFF',
      },
    ],
    [
      'expo-secure-store',
      {
        configureAndroidBackup: false,
        faceIDPermission: 'Allow HEYVO to protect access to your encrypted device keys.',
      },
    ],
    'expo-sqlite',
    [
      'expo-image-picker',
      {
        photosPermission: 'Allow HEYVO to attach photos and videos for encrypted sharing.',
        cameraPermission: 'Allow HEYVO to capture photos and videos for encrypted sharing.',
      },
    ],
    [
      'expo-audio',
      {
        microphonePermission: 'Allow HEYVO to record audio messages and encrypted calls.',
      },
    ],
    [
      'expo-video',
      {
        supportsBackgroundPlayback: false,
        supportsPictureInPicture: false,
      },
    ],
    [
      'expo-contacts',
      {
        contactsPermission: 'Optional: search your address book to start encrypted chats.',
      },
    ],
    '@config-plugins/react-native-webrtc',
    [
      'expo-build-properties',
      {
        android: {
          compileSdkVersion: 37,
          targetSdkVersion: 37,
          minSdkVersion: 24,
          buildToolsVersion: '36.0.0',
          enableProguardInReleaseBuilds: true,
          enableShrinkResourcesInReleaseBuilds: true,
        },
        ios: {
          deploymentTarget: '16.4',
        },
      },
    ],
    [
      './plugins/withHeyvoNativeCalling.js',
      {
        apnsEnvironment: process.env.EXPO_PUBLIC_APNS_ENV === 'production' ? 'production' : 'development',
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    proprietaryOwner: 'Ashirwad Kumar',
    router: {
      origin: false,
    },
  },
});
