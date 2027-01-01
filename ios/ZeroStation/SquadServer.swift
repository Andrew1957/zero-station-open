import Foundation
import Network

// Wi-Fi only. One listener serves the immutable game, a second speaks RFC 6455
// via Network.framework. The same JS room rules run on the iPhone and in Node.
final class SquadServer {
    typealias Endpoint = [String: Any]
    typealias Completion = (Result<Endpoint, Error>) -> Void
    var event: ((String, Int, String) -> Void)?
    private let page: URL
    private var html: Data?
    private var http: NWListener?
    private var ws: NWListener?
    private var clients: [Int: NWConnection] = [:]
    private var pending: [Int: Int] = [:]
    private var idle: [Int: Date] = [:]
    private var sockets = Set<Int>()
    private var sequence = 0
    private var starting: Completion?
    private var address = ""
    private var running = false
    private var ready = Set<Bool>()
    private var timer: Timer?

    init(page: URL) { self.page = page }

    private func wifiAddress() -> String? {
        #if targetEnvironment(simulator)
            // UI regression tests are local and don't need a LAN or a Wi-Fi adapter.
            if ProcessInfo.processInfo.arguments.contains("-LocalRoomTest") { return "127.0.0.1" }
        #endif
        var list: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&list) == 0, let first = list else { return nil }
        defer { freeifaddrs(first) }
        var cur = list
        while let p = cur {
            defer { cur = p.pointee.ifa_next }
            guard String(cString: p.pointee.ifa_name) == "en0",
                let addr = p.pointee.ifa_addr, addr.pointee.sa_family == UInt8(AF_INET)
            else { continue }
            var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            if getnameinfo(
                addr, socklen_t(addr.pointee.sa_len), &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST)
                == 0
            {
                return String(cString: host)
            }
        }
        return nil
    }

    private func fail(_ message: String) {
        let done = starting
        starting = nil
        if running { event?("failed", 0, message) }
        stop()
        done?(
            .failure(NSError(domain: "ZeroStation", code: 1, userInfo: [NSLocalizedDescriptionKey: message])))
    }

    func start(_ done: @escaping Completion) {
        starting = done
        guard let ip = wifiAddress() else {
            fail("请先连接 Wi-Fi，再创建房间。")
            return
        }
        address = ip
        do {
            html = try Data(contentsOf: page, options: .mappedIfSafe)
            http = try listen(webSocket: false)
            ws = try listen(webSocket: true)
            timer = Timer.scheduledTimer(withTimeInterval: 3, repeats: true) { [weak self] _ in
                guard let self else { return }
                for (id, expiry) in self.idle where expiry < Date() { self.close(id: id) }
                if self.running && self.wifiAddress() != self.address {
                    self.fail("Wi-Fi 地址已改变，请重新创建房间。")
                }
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 14) { [weak self] in
                if self?.starting != nil { self?.fail("请允许本地网络访问，并检查 Wi-Fi。") }
            }
        } catch { fail("本地房间启动失败，请检查 Wi-Fi 与本地网络权限。") }
    }

    private func listen(webSocket: Bool) throws -> NWListener {
        let tcp = NWProtocolTCP.Options()
        tcp.noDelay = true
        let params = NWParameters(tls: nil, tcp: tcp)
        params.requiredLocalEndpoint = .hostPort(host: .init(address), port: .any)
        params.prohibitedInterfaceTypes = [.cellular]
        if webSocket {
            let options = NWProtocolWebSocket.Options()
            options.autoReplyPing = true
            options.maximumMessageSize = 4096
            params.defaultProtocolStack.applicationProtocols.insert(options, at: 0)
        }
        let listener = try NWListener(using: params)
        listener.stateUpdateHandler = { [weak self] state in
            guard let self else { return }
            switch state {
            case .ready:
                self.ready.insert(webSocket)
                guard self.ready.count == 2, let port = self.http?.port, let socketPort = self.ws?.port,
                    port.rawValue > 0, socketPort.rawValue > 0, let done = self.starting
                else { return }
                self.starting = nil
                self.running = true
                done(
                    .success([
                        "url": "http://\(self.address):\(port.rawValue)/", "port": Int(socketPort.rawValue),
                    ]))
            case .failed:
                self.fail("房间已关闭。请检查本地网络权限和 Wi-Fi。")
            default: break
            }
        }
        listener.newConnectionHandler = { [weak self] connection in
            guard let self, self.running, self.clients.count < 12 else {
                connection.cancel()
                return
            }
            self.sequence += 1
            let id = self.sequence
            self.clients[id] = connection
            self.idle[id] = Date().addingTimeInterval(12)
            connection.stateUpdateHandler = { [weak self] state in
                guard let self, self.clients[id] != nil else { return }
                switch state {
                case .ready:
                    if webSocket {
                        self.sockets.insert(id)
                        self.event?("open", id, "")
                        self.readMessage(id)
                    } else {
                        self.readRequest(id, buffer: Data())
                    }
                case .failed, .cancelled: self.close(id: id)
                default: break
                }
            }
            connection.start(queue: .main)
        }
        listener.start(queue: .main)
        return listener
    }

    private func readRequest(_ id: Int, buffer: Data) {
        clients[id]?.receive(minimumIncompleteLength: 1, maximumLength: 8192) {
            [weak self] data, _, complete, error in
            guard let self, let connection = self.clients[id] else { return }
            guard let data, error == nil, data.count + buffer.count <= 8192 else {
                self.close(id: id)
                return
            }
            var bytes = buffer
            bytes.append(data)
            guard bytes.range(of: Data("\r\n\r\n".utf8)) != nil else {
                if complete { self.close(id: id) } else { self.readRequest(id, buffer: bytes) }
                return
            }
            let request =
                String(decoding: bytes.prefix(2048), as: UTF8.self).split(separator: "\r\n").first?.split(
                    separator: " ") ?? []
            guard request.count == 3, ["GET", "HEAD"].contains(String(request[0])),
                ["/", "/index.html", "/zero-station-offline.html"].contains(
                    String(request[1].prefix { $0 != "?" })),
                let html = self.html
            else {
                connection.send(
                    content: Data(
                        "HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n".utf8),
                    completion: .contentProcessed { [weak self] _ in self?.close(id: id) })
                return
            }
            let headers = [
                "HTTP/1.1 200 OK", "Content-Type: text/html; charset=utf-8", "Content-Length: \(html.count)",
                "Connection: close", "Cache-Control: no-store", "X-Content-Type-Options: nosniff",
                "X-Frame-Options: DENY", "Referrer-Policy: no-referrer", "", "",
            ].joined(separator: "\r\n")
            self.idle[id] = Date().addingTimeInterval(35)
            connection.send(content: Data(headers.utf8), completion: .idempotent)
            connection.send(
                content: request[0] == "GET" ? html : nil, contentContext: .finalMessage,
                isComplete: true, completion: .contentProcessed { [weak self] _ in self?.close(id: id) })
        }
    }

    private func readMessage(_ id: Int) {
        clients[id]?.receiveMessage { [weak self] data, context, _, error in
            guard let self, self.sockets.contains(id) else { return }
            guard error == nil,
                let meta = context?.protocolMetadata(definition: NWProtocolWebSocket.definition)
                    as? NWProtocolWebSocket.Metadata, meta.opcode != .close
            else {
                self.close(id: id)
                return
            }
            if meta.opcode == .text, let data, data.count <= 4096,
                let body = String(data: data, encoding: .utf8)
            {
                self.idle[id] = Date().addingTimeInterval(16)
                self.event?("message", id, body)
            }
            self.readMessage(id)
        }
    }

    func send(id: Int, text: String) {
        guard let c = clients[id], sockets.contains(id), text.utf8.count <= 65536 else { return }
        if pending[id, default: 0] > 20 {
            close(id: id)
            return
        }
        pending[id, default: 0] += 1
        let metadata = NWProtocolWebSocket.Metadata(opcode: .text)
        let context = NWConnection.ContentContext(identifier: "squad", metadata: [metadata])
        c.send(
            content: Data(text.utf8), contentContext: context, isComplete: true,
            completion: .contentProcessed { [weak self] error in
                guard let self, self.clients[id] != nil else { return }
                self.pending[id, default: 1] -= 1
                if error != nil { self.close(id: id) }
            })
    }

    func close(id: Int, graceful: Bool = false) {
        guard let client = clients.removeValue(forKey: id) else { return }
        idle.removeValue(forKey: id)
        pending.removeValue(forKey: id)
        let webSocket = sockets.remove(id) != nil
        if webSocket { event?("close", id, "") }
        guard webSocket && graceful else {
            client.cancel()
            return
        }
        // Queue the close after the broker's final message. Immediate cancel
        // can discard the reason (disband/kick), causing a pointless reconnect.
        let metadata = NWProtocolWebSocket.Metadata(opcode: .close)
        metadata.closeCode = .protocolCode(.normalClosure)
        let context = NWConnection.ContentContext(identifier: "squad-close", metadata: [metadata])
        client.send(
            content: Data(), contentContext: context, isComplete: true,
            completion: .contentProcessed { _ in client.cancel() })
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak client] in client?.cancel() }
    }

    func stop() {
        running = false
        ready.removeAll()
        timer?.invalidate()
        timer = nil
        event = nil
        let done = starting
        starting = nil
        http?.cancel()
        ws?.cancel()
        http = nil
        ws = nil
        for id in Array(clients.keys) { close(id: id, graceful: true) }
        html = nil
        done?(
            .failure(NSError(domain: "ZeroStation", code: 2, userInfo: [NSLocalizedDescriptionKey: "已取消开房"])))
    }
}
