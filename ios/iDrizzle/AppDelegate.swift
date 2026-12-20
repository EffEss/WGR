import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
               options connectionOptions: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        // One viewer per scene. Folding and rotating resize its safe area in place.
        let window = UIWindow(windowScene: scene)
        window.rootViewController = RadarViewController()
        self.window = window
        window.makeKeyAndVisible()
    }
}
