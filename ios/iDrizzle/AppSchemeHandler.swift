import Foundation
import WebKit

final class AppSchemeHandler: NSObject, WKURLSchemeHandler {
    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        guard let url = task.request.url, url.host == "local", url.path == "/mrww.html",
              let file = Bundle.main.url(forResource: "mrww", withExtension: "html"),
              let page = try? Data(contentsOf: file, options: .mappedIfSafe) else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        task.didReceive(URLResponse(url: url, mimeType: "text/html",
                                    expectedContentLength: page.count, textEncodingName: "utf-8"))
        task.didReceive(page)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {}
}
