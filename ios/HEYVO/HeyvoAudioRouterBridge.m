#import <AVFoundation/AVFoundation.h>
#import <React/RCTBridgeModule.h>
#import <React/RCTEventEmitter.h>

#if __has_include(<WebRTC/RTCAudioSession.h>)
#import <WebRTC/RTCAudioSession.h>
#endif

void HeyvoConfigureWebRtcManualAudio(BOOL manualAudio) {
#if __has_include(<WebRTC/RTCAudioSession.h>)
  RTCAudioSession *rtcAudio = [RTCAudioSession sharedInstance];
  rtcAudio.useManualAudio = manualAudio;
#else
  (void)manualAudio;
#endif
}

void HeyvoSetWebRtcAudioActive(BOOL active) {
#if __has_include(<WebRTC/RTCAudioSession.h>)
  RTCAudioSession *rtcAudio = [RTCAudioSession sharedInstance];
  AVAudioSession *avSession = [AVAudioSession sharedInstance];
  if (active) {
    [rtcAudio audioSessionDidActivate:avSession];
    rtcAudio.isAudioEnabled = YES;
  } else {
    rtcAudio.isAudioEnabled = NO;
    [rtcAudio audioSessionDidDeactivate:avSession];
  }
#else
  (void)active;
#endif
}

@interface RCT_EXTERN_MODULE(HeyvoAudioRouter, RCTEventEmitter)

RCT_EXTERN_METHOD(startAudioSession:(BOOL)preferSpeaker
                  isVideo:(BOOL)isVideo
                  resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(stopAudioSession:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getAudioRoutes:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(selectAudioRoute:(NSString *)routeType
                  deviceId:(NSString * _Nullable)deviceId
                  resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(syncAuthContext:(NSString * _Nullable)apiBaseUrl
                  accessToken:(NSString * _Nullable)accessToken)

RCT_EXTERN_METHOD(setWebRtcAudioActive:(BOOL)active)

RCT_EXTERN_METHOD(startRingbackTone:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(stopRingbackTone:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(startIncomingRingtone:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(stopIncomingRingtone:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)

@end
