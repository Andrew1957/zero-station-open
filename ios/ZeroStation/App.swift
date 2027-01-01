import UIKit
import WebKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(
        _ application: UIApplication, configurationForConnecting session: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        let configuration = UISceneConfiguration(name: nil, sessionRole: session.role)
        configuration.delegateClass = GameScene.self
        return configuration
    }
}

final class GameScene: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(
        _ scene: UIScene, willConnectTo session: UISceneSession,
        options connectionOptions: UIScene.ConnectionOptions
    ) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = GameController()
        self.window = window
        window.makeKeyAndVisible()
    }

    func sceneDidDisconnect(_ scene: UIScene) {
        (window?.rootViewController as? GameController)?.shutdown()
        window = nil
    }
}

// Only the bundled game can talk to this bridge. A pasted invite opens a
// WebSocket in the game's JS, never a remote document with native privileges.
final class GameController: UIViewController, WKNavigationDelegate, WKScriptMessageHandlerWithReply {
    private var game: WKWebView!
    private let page = Bundle.main.url(forResource: "zero-station-offline", withExtension: "html")!
    // Only a build-time origin from the signed game bundle may open Safari.
    private lazy var lobby: String? = {
        guard let file = try? FileHandle(forReadingFrom: page) else { return nil }
        defer { try? file.close() }
        guard let data = try? file.read(upToCount: 4096) else { return nil }
        let markup = String(decoding: data, as: UTF8.self)
        guard let tag = markup.range(of: #"<meta name="station-lobby" content=""#),
            let end = markup[tag.upperBound...].firstIndex(of: "\"") else { return nil }
        let value = String(markup[tag.upperBound..<end])
        guard let url = URL(string: value), url.scheme == "https", url.host != nil,
            url.user == nil, url.password == nil, url.path == "/",
            url.query == nil, url.fragment == nil else { return nil }
        return value
    }()
    private var server: SquadServer?
    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { [.bottom] }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .landscape }

    override func viewDidLoad() {
        super.viewDidLoad()
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "station")
        game = WKWebView(frame: view.bounds, configuration: config)
        game.navigationDelegate = self
        game.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        game.scrollView.contentInsetAdjustmentBehavior = .never
        game.scrollView.bounces = false
        game.scrollView.pinchGestureRecognizer?.isEnabled = false
        game.allowsLinkPreview = false
        game.isOpaque = false
        view.backgroundColor = UIColor(red: 0.05, green: 0.11, blue: 0.13, alpha: 1)
        view.addSubview(game)
        game.loadFileURL(page, allowingReadAccessTo: page)
    }

    func shutdown() {
        server?.stop()
        server = nil
        UIApplication.shared.isIdleTimerDisabled = false
        game?.configuration.userContentController.removeScriptMessageHandler(
            forName: "station", contentWorld: .page)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        server?.stop()
        server = nil
        UIApplication.shared.isIdleTimerDisabled = false
        webView.loadFileURL(page, allowingReadAccessTo: page)
    }

    func webView(
        _ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        let url = navigationAction.request.url
        decisionHandler(
            url?.isFileURL == true && url?.standardizedFileURL.path == page.path ? .allow : .cancel)
    }

    private func share(_ item: Any, cleanup: URL? = nil) {
        let sheet = UIActivityViewController(activityItems: [item], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = view
        sheet.popoverPresentationController?.sourceRect = CGRect(
            x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
        sheet.completionWithItemsHandler = { _, _, _, _ in
            if let temp = cleanup { try? FileManager.default.removeItem(at: temp) }
        }
        present(sheet, animated: true)
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage,
        replyHandler reply: @escaping (Any?, String?) -> Void
    ) {
        guard message.frameInfo.isMainFrame, message.webView === game,
            game.url?.isFileURL == true, game.url?.path == page.path,
            let msg = message.body as? [String: Any], let op = msg["op"] as? String
        else {
            reply(nil, "无效的游戏页面")
            return
        }
        let text = msg["text"] as? String ?? ""
        let id = msg["id"] as? Int ?? -1
        switch op {
        case "start":
            server?.stop()
            let next = SquadServer(page: page)
            server = next
            next.event = { [weak self, weak next] event, id, body in
                guard let self, self.server === next else { return }
                // Untrusted network payloads are values, never script source.
                self.game.callAsyncJavaScript(
                    "window.zeroNativeEvent?.(event, peer, body)",
                    arguments: ["event": event, "peer": id, "body": body],
                    in: nil, in: .page, completionHandler: nil)
            }
            next.start { result in
                switch result {
                case .success(let endpoint): reply(endpoint, nil)
                case .failure(let error): reply(nil, error.localizedDescription)
                }
            }
            return
        case "send": server?.send(id: id, text: text)
        case "close": server?.close(id: id, graceful: true)
        case "stop":
            server?.stop()
            server = nil
        case "awake": UIApplication.shared.isIdleTimerDisabled = msg["on"] as? Bool == true
        case "copy", "share":
            guard text.utf8.count < 1024, let url = URL(string: text),
                ["http", "https"].contains(url.scheme), url.host != nil
            else {
                reply(nil, "邀请地址无效")
                return
            }
            if op == "copy" { UIPasteboard.general.string = text } else { share(url) }
        case "cloud":
            guard let base = lobby, text.hasPrefix(base + "#"), text.utf8.count <= base.utf8.count + 16,
                let url = URL(string: text) else {
                reply(nil, "公网地址无效")
                return
            }
            UIApplication.shared.open(url)
        case "export":
            do {
                guard text.utf8.count < 131072, let data = text.data(using: .utf8) else {
                    reply(nil, "存档格式错误")
                    return
                }
                _ = try JSONSerialization.jsonObject(with: data)
                let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
                try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                let target = dir.appendingPathComponent("zero-station-v7.json")
                try data.write(to: target, options: .atomic)
                share(target, cleanup: dir)
            } catch {
                reply(nil, "存档无法导出")
                return
            }
        default:
            reply(nil, "未知操作")
            return
        }
        reply(true, nil)
    }
}
