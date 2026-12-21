import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    // Once installed, the full app receives the Clip's default and demo links.
    private func isTour(_ activity: NSUserActivity) -> Bool {
        guard activity.activityType == NSUserActivityTypeBrowsingWeb,
              let url = activity.webpageURL, url.scheme == "https",
              url.host == "appclip.apple.com" || url.host == "apps.apple.com",
              url.path == "/id",
              let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems
        else { return false }
        return items.contains { $0.name == "p" && $0.value == "com.idrizzle.app.ChicagoTour" }
    }

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
               options connectionOptions: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        // One viewer per scene. Folding and rotating resize its safe area in place.
        let window = UIWindow(windowScene: scene)
        let radar = RadarViewController()
        radar.startWithTour = connectionOptions.userActivities.contains(where: isTour)
        window.rootViewController = radar
        self.window = window
        window.makeKeyAndVisible()
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        guard isTour(userActivity) else { return }
        (window?.rootViewController as? RadarViewController)?.replayTour()
    }
}
