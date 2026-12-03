# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in /usr/local/Cellar/android-sdk/24.3.3/tools/proguard/proguard-android.txt
# You can edit the include path and order by changing the proguardFiles
# directive in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# react-native-reanimated
-keep class com.swmansion.reanimated.** { *; }
-keep class com.facebook.react.turbomodule.** { *; }

# HEYVO native WebRTC and CallKeep release R8 rules
-dontwarn org.webrtc.Dav1dDecoder$Natives
-dontwarn org.webrtc.**
-keep class org.webrtc.** { *; }
-keep class com.oney.WebRTCModule.** { *; }
-keep class io.wazo.callkeep.** { *; }
-keepclassmembers class * {
  @com.facebook.react.bridge.ReactMethod <methods>;
}

# Add any project specific keep options here:
