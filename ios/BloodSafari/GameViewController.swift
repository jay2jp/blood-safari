import GameController
import UIKit
import WebKit

/// Shows the web game (bundled in the app's `web` folder) full screen and passes the
/// controller in natively: Apple's GameController framework reads the Backbone, and each
/// frame the sticks, triggers and buttons go to the page as `window.__nativePad`, in the
/// same order as the web Gamepad API's standard mapping.
final class GameViewController: UIViewController {
    private var webView: WKWebView!
    private var displayLink: CADisplayLink?
    private var lastSent = ""

    override func loadView() {
        let config = WKWebViewConfiguration()
        let root = Bundle.main.resourceURL!.appendingPathComponent("web", isDirectory: true)
        config.setURLSchemeHandler(BundleSchemeHandler(root: root), forURLScheme: "app")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        webView = WKWebView(frame: .zero, configuration: config)
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 0.75, green: 0.9, blue: 1.0, alpha: 1.0)
        if #available(iOS 16.4, *) { webView.isInspectable = true }
        view = webView
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        webView.load(URLRequest(url: URL(string: "app://game/index.html")!))
        NotificationCenter.default.addObserver(self, selector: #selector(controllersChanged),
                                               name: .GCControllerDidConnect, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(controllersChanged),
                                               name: .GCControllerDidDisconnect, object: nil)
        let link = CADisplayLink(target: self, selector: #selector(tick))
        link.add(to: .main, forMode: .common)
        displayLink = link
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        webView.becomeFirstResponder()
    }

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .landscape }

    @objc private func controllersChanged() { lastSent = "" }

    @objc private func tick() {
        guard let pad = GCController.controllers().first(where: { $0.extendedGamepad != nil }),
              let g = pad.extendedGamepad else {
            if lastSent != "none" {
                lastSent = "none"
                webView.evaluateJavaScript("window.__nativePad = null", completionHandler: nil)
            }
            return
        }
        func num(_ v: Float) -> String { String(format: "%.3f", v) }
        // Gamepad API axes point down for "up", so the Y axes are flipped.
        let axes = [g.leftThumbstick.xAxis.value, -g.leftThumbstick.yAxis.value,
                    g.rightThumbstick.xAxis.value, -g.rightThumbstick.yAxis.value].map(num)
        let order: [GCControllerButtonInput?] = [
            g.buttonA, g.buttonB, g.buttonX, g.buttonY,
            g.leftShoulder, g.rightShoulder, g.leftTrigger, g.rightTrigger,
            g.buttonOptions, g.buttonMenu, g.leftThumbstickButton, g.rightThumbstickButton,
            g.dpad.up, g.dpad.down, g.dpad.left, g.dpad.right, g.buttonHome,
        ]
        let buttons = order.map { num($0?.value ?? 0) }
        let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: " -"))
        let name = String((pad.vendorName ?? "Controller").unicodeScalars.filter { allowed.contains($0) })
        let js = "window.__nativePad={id:\"\(name) (native)\",axes:[\(axes.joined(separator: ","))],buttons:[\(buttons.joined(separator: ","))]}"
        if js != lastSent {
            lastSent = js
            webView.evaluateJavaScript(js, completionHandler: nil)
        }
    }
}

/// Serves the bundled web game at app://game/ so fetch() and WebAssembly work as on a website.
final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    private let root: URL

    init(root: URL) { self.root = root.standardizedFileURL }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }
        let file = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL
        guard file.path.hasPrefix(root.path), let data = try? Data(contentsOf: file) else {
            let missing = HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: [:])!
            task.didReceive(missing)
            task.didFinish()
            return
        }
        let headers = ["Content-Type": Self.mimeType(file.pathExtension),
                       "Content-Length": String(data.count),
                       "Cache-Control": "no-cache"]
        let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

    private static func mimeType(_ ext: String) -> String {
        switch ext.lowercased() {
        case "html": return "text/html; charset=utf-8"
        case "js": return "text/javascript; charset=utf-8"
        case "wasm": return "application/wasm"
        case "png": return "image/png"
        case "webmanifest", "json": return "application/json"
        case "css": return "text/css"
        default: return "application/octet-stream"
        }
    }
}
