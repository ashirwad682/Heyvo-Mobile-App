internal import Expo

@objc(SceneDelegate)
class SceneDelegate: ExpoAppSceneDelegate {
  override func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    _ = RNCallKeep.continueUserActivity(userActivity)
    super.scene(scene, continue: userActivity)
  }
}
