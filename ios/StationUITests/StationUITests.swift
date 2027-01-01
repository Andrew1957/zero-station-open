import CoreImage
import XCTest

// Launch a real WKWebView on a simulator. An independent WebSocket peer reads
// the QR from the screen and joins the native LAN server, without test hooks.
final class StationUITests: XCTestCase {
    private let app = XCUIApplication()

    private func button(_ text: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
    }

    private func tap(_ text: String) throws {
        let control = button(text)
        guard control.waitForExistence(timeout: 20) else {
            XCTFail("Missing button: " + text + "\n" + app.debugDescription)
            throw NSError(domain: "StationTest", code: 1)
        }
        control.tap()
    }

    private func photo(_ label: String) -> XCUIScreenshot {
        let capture = XCUIScreen.main.screenshot()
        let item = XCTAttachment(screenshot: capture)
        item.name = label
        item.lifetime = .keepAlways
        add(item)
        return capture
    }

    // The optional paired run transfers just the invitation from Core Image
    // to a second simulator. All game traffic goes through the native host.
    @MainActor
    private func joinPair(_ address: URL) async throws {
        var request = URLRequest(url: address)
        request.timeoutInterval = 65
        let (data, response) = try await URLSession.shared.data(for: request)
        XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 200)
        let link = String(decoding: data, as: UTF8.self)
        XCTAssertTrue(link.hasPrefix("http://127.0.0.1:") && link.contains("#join="))
        let field = app.textFields.matching(NSPredicate(format: "label CONTAINS %@", "邀请链接")).firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5), app.debugDescription)
        field.tap()
        field.typeText(link)
        try tap("加入房间")
        try tap("准备就绪")
        XCTAssertTrue(button("标记集合点").waitForExistence(timeout: 25), app.debugDescription)
        try tap("标记集合点")
        button("开火").press(forDuration: 0.45)
        try tap("电磁脉冲")
        _ = photo("wing")
        XCTAssertTrue(button("创建房间").waitForExistence(timeout: 25), app.debugDescription)
        XCTAssertTrue(app.staticTexts["队长已解散房间。"].waitForExistence(timeout: 5), app.debugDescription)
    }

    @MainActor
    func testLocalHost() async throws {
        continueAfterFailure = false
        app.launchArguments = ["-LocalRoomTest"]
        app.launch()
        XCTAssertTrue(button("组队联机").waitForExistence(timeout: 35), app.debugDescription)
        _ = photo("menu")
        try tap("组队联机")
        let environment = ProcessInfo.processInfo.environment
        let pair = environment["STATION_PAIR_ENDPOINT"].flatMap(URL.init(string:))
        if let pair, environment["STATION_PAIR_ROLE"] == "guest" {
            try await joinPair(pair)
            return
        }
        try tap("创建房间")
        XCTAssertTrue(button("解散房间").waitForExistence(timeout: 15), app.debugDescription)
        let shot = photo("lobby")
        let detector = try XCTUnwrap(
            CIDetector(
                ofType: CIDetectorTypeQRCode, context: nil,
                options: [CIDetectorAccuracy: CIDetectorAccuracyHigh]))
        let picture = try XCTUnwrap(CIImage(data: shot.pngRepresentation))
        let barcode = try XCTUnwrap(detector.features(in: picture).first as? CIQRCodeFeature)
        let link = try XCTUnwrap(barcode.messageString.flatMap(URL.init(string:)))
        let params = URLComponents(string: "?" + (link.fragment ?? ""))?.queryItems
        let code = try XCTUnwrap(params?.first { $0.name == "join" }?.value)
        let port = try XCTUnwrap(params?.first { $0.name == "ws" }?.value)
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 10
        config.timeoutIntervalForResource = 30
        let session = URLSession(configuration: config)
        defer { session.invalidateAndCancel() }
        let (page, response) = try await session.data(from: link)
        XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 200)
        XCTAssertTrue(String(decoding: page.prefix(12000), as: UTF8.self).contains("零号哨站"))
        XCTAssertGreaterThan(page.count, 4_000_000)
        let addr = try XCTUnwrap(URL(string: "ws://" + (link.host ?? "") + ":" + port + "/squad"))
        let peer = session.webSocketTask(with: addr)
        peer.resume()
        defer { peer.cancel(with: .normalClosure, reason: nil) }
        func post(_ body: [String: Any]) async throws {
            try await peer.send(
                .string(String(decoding: JSONSerialization.data(withJSONObject: body), as: UTF8.self)))
        }
        func receive(_ op: String) async throws -> [String: Any] {
            for _ in 0..<8 {
                if case .string(let text) = try await peer.receive(),
                    let data = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
                    data["op"] as? String == op
                {
                    return data
                }
            }
            throw NSError(domain: "StationTest", code: 2)
        }
        try await post(["op": "hello", "kind": "join", "name": "飞鱼", "code": code, "v": 1])
        let welcome = try await receive("welcome")
        XCTAssertEqual(welcome["id"] as? Int, 2)
        try await post(["op": "ready", "on": true])
        let extra = session.webSocketTask(with: addr)
        defer { extra.cancel(with: .normalClosure, reason: nil) }
        if let pair {
            extra.resume()
            try await extra.send(
                .string("{\"op\":\"hello\",\"kind\":\"join\",\"v\":1,\"name\":\"远灯\",\"code\":\"\(code)\"}"))
            guard case .string(let text) = try await extra.receive(), text.contains("welcome") else {
                return XCTFail("Fourth slot fixture could not connect")
            }
            try await extra.send(.string("{\"op\":\"ready\",\"on\":true}"))
            var request = URLRequest(url: pair)
            request.httpMethod = "POST"
            request.httpBody = Data(link.absoluteString.utf8)
            let (_, response) = try await session.data(for: request)
            XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 200)
        }
        let keepAlive = Task {
            while !Task.isCancelled {
                try await Task.sleep(nanoseconds: 2_000_000_000)
                try await peer.send(.string("{\"op\":\"ping\"}"))
                if pair != nil { try await extra.send(.string("{\"op\":\"ping\"}")) }
            }
        }
        defer { keepAlive.cancel() }
        if pair != nil {
            for _ in 0..<32 {
                let room = try await receive("room")
                let players = room["players"] as? [[String: Any]] ?? []
                if players.count == 4 && players.allSatisfy({ $0["ready"] as? Bool == true }) { break }
            }
        }
        try tap("全员出发")
        let packet = try await receive("frame")
        let world = try XCTUnwrap(packet["world"] as? [String: Any])
        XCTAssertEqual((world["members"] as? [Any])?.count, pair == nil ? 2 : 4)
        XCTAssertEqual((world["enemies"] as? [Any])?.count, pair == nil ? 4 : 6)
        XCTAssertTrue(button("标记集合点").waitForExistence(timeout: 10))
        if pair != nil {
            var marked = false
            var shot = false
            var emp = false
            for _ in 0..<430 {
                let frame = try await receive("frame")
                let sample = try XCTUnwrap(frame["world"] as? [String: Any])
                let members = try XCTUnwrap(sample["members"] as? [[String: Any]])
                let guest = try XCTUnwrap(members.first { $0["id"] as? Int == 4 })
                marked = marked || ((sample["mark"] as? [String: Any])?["id"] as? Int == 4)
                shot = shot || (guest["shots"] as? Int ?? 0) > 0
                emp = emp || (guest["emp"] as? Double ?? 0) > 0
                if marked && shot && emp { break }
            }
            XCTAssertTrue(marked && shot && emp, "Expected marker, gunfire and EMP from the second phone")
        }
        try tap("标记集合点")
        try await Task.sleep(nanoseconds: 500_000_000)
        _ = photo("mission")
        try tap("暂停游戏")
        try tap("解散小队并退出")
        XCTAssertTrue(button("组队联机").waitForExistence(timeout: 10))
    }
}
