import UIKit
import WebKit
#if APPCLIP
import StoreKit
#endif

final class RadarViewController: UIViewController, WKNavigationDelegate {
    private let feeds = GlobeFeedBridge()
    private weak var viewer: WKWebView?
    var startWithTour = false

    func replayTour() {
        viewer?.evaluateJavaScript("window.dispatchEvent(new Event('drizzle-tour'))")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 13/255, green: 17/255, blue: 23/255, alpha: 1)
        let config = WKWebViewConfiguration()
        config.userContentController.addScriptMessageHandler(feeds, contentWorld: .page, name: "mrww")
        config.setURLSchemeHandler(AppSchemeHandler(), forURLScheme: "app")
        let globe = WKWebView(frame: .zero, configuration: config)
        viewer = globe
        globe.isOpaque = false
        globe.backgroundColor = view.backgroundColor
        globe.navigationDelegate = self
        globe.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(globe)
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            globe.topAnchor.constraint(equalTo: safe.topAnchor),
            globe.bottomAnchor.constraint(equalTo: safe.bottomAnchor),
            globe.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
            globe.trailingAnchor.constraint(equalTo: safe.trailingAnchor)
        ])
        #if APPCLIP
        let query = "?tour=chicago&clip=1"
        #else
        let query = startWithTour ? "?tour=chicago" : ""
        #endif
        globe.load(URLRequest(url: URL(string: "app://local/mrww.html" + query)!))
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        #if APPCLIP
        if action.navigationType == .linkActivated, url?.absoluteString == "app://local/install" {
            decisionHandler(.cancel)
            if let scene = view.window?.windowScene {
                SKOverlay(configuration: SKOverlay.AppClipConfiguration(position: .bottom)).present(in: scene)
            }
            return
        }
        #endif
        if action.navigationType == .linkActivated, let url, url.scheme == "https" {
            UIApplication.shared.open(url)
        }
        decisionHandler(url?.scheme == "app" && url?.host == "local" ? .allow : .cancel)
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
    override var prefersHomeIndicatorAutoHidden: Bool { true }

    deinit { feeds.close() }
}

private final class GlobeFeedBridge: NSObject, WKScriptMessageHandlerWithReply, URLSessionTaskDelegate {
    private lazy var session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 15
        config.timeoutIntervalForResource = 30
        return URLSession(configuration: config, delegate: self, delegateQueue: nil)
    }()

    func close() { session.invalidateAndCancel() }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        let hosts: Set<String> = ["sirocco.accuweather.com", "aviationweather.gov", "dss.imd.gov.in",
                "www.jma.go.jp", "geo.weather.gc.ca", "api-open.data.gov.sg", "dgs-backend-app-assets-production.s3.ap-southeast-1.amazonaws.com",
                                  "object-store.os-api.cci1.ecmwf.int", "s3.waw3-1.cloudferro.com", "noaa-mrms-pds.s3.amazonaws.com"]
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.host == "local",
              let address = message.body as? String, let url = URL(string: address),
              url.scheme == "https", let host = url.host, hosts.contains(host),
              url.port == nil, url.user == nil else {
            replyHandler(nil, "Invalid radar request")
            return
        }
        session.dataTask(with: url) { data, response, _ in
            let status = (response as? HTTPURLResponse)?.statusCode
            let result: [String: Any]
            if let data, status == 200, data.count <= 32_000_000 {
                result = ["status": 200, "data": data.base64EncodedString()]
            } else {
                result = ["status": status == 404 ? 404 : 503]
            }
            DispatchQueue.main.async { replyHandler(result, nil) }
        }.resume()
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
