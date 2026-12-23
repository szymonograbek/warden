import Foundation

struct Trouble: Error {
    let code: String
    let message: String
}

typealias Fields = [String: Any]

/// The vault in the extension's process. Blood does the work in `apps/bridge`; this passes commands,
/// the network and the account file. It stays on the main thread, because Blood's vault belongs to one thread.
@MainActor
final class Vault {
    static let shared = Vault()

    private static let staysOpenFor: TimeInterval = 5 * 60

    private let handle: UInt64
    private let file: URL
    private var readAt: Date?
    private var closesAt = Date.distantPast
    private let web: URLSession = {
        let plain = URLSessionConfiguration.ephemeral
        plain.httpCookieStorage = nil
        plain.urlCache = nil
        plain.timeoutIntervalForRequest = 20
        return URLSession(configuration: plain)
    }()

    private init() {
        #if os(macOS)
        let platform = "mac"
        #else
        let platform = "iphone"
        #endif
        handle = warden_open(platform, platform.utf8.count, "", 0, "", 0)
        var path = [UInt8](repeating: 0, count: 1024)
        let length = Int(warden_folder(&path, path.count))
        file = URL(fileURLWithPath: String(decoding: path.prefix(length), as: UTF8.self)).appendingPathComponent("account.json")
    }

    private var changedAt: Date? { try? FileManager.default.attributesOfItem(atPath: file.path)[.modificationDate] as? Date }

    /// Open from an earlier request, with nothing newer on disk.
    var isOpen: Bool { Date.now < closesAt && readAt != nil && readAt == changedAt }

    var kindOfBiometrics: String? {
        switch warden_biometrics() {
        case 1: "Touch ID"
        case 2: "Face ID"
        default: nil
        }
    }

    func load() throws {
        guard let text = try? String(contentsOf: file, encoding: .utf8) else { throw Trouble(code: "signed_out", message: "Open Warden and sign in first.") }
        readAt = changedAt
        closesAt = .distantPast
        try ask("load", ["account": text])
    }

    func unlock(password: String) throws { try open("unlock", ["password": password]) }

    /// False when the person turned the request down or was not recognized.
    func unlockWithBiometrics() async throws -> Bool {
        let key = await Task.detached { () -> Data? in
            let reason = "fill in for you"
            var room = [UInt8](repeating: 0, count: 128)
            let length = warden_key_release(reason, reason.utf8.count, &room, room.count)
            return length > 0 ? Data(room.prefix(Int(length))) : nil
        }.value
        guard let key else { return false }
        try open("unlock_with_key", ["key": key.base64url])
        return true
    }

    private func open(_ command: String, _ fields: Fields) throws {
        try ask(command, fields)
        closesAt = .now + Self.staysOpenFor
    }

    @discardableResult
    func ask(_ command: String, _ fields: Fields = [:]) throws -> Fields {
        let request = try JSONSerialization.data(withJSONObject: fields.merging(["do": command]) { $1 })
        let length = Int(request.withUnsafeBytes { warden_call(handle, UInt64(Date.now.timeIntervalSince1970 * 1000), $0.baseAddress, $0.count) })
        var reply = Data(count: length)
        let isWhole = reply.withUnsafeMutableBytes { warden_reply(handle, $0.baseAddress, $0.count) }
        guard isWhole, let answer = try? JSONSerialization.jsonObject(with: reply) as? Fields else { throw Trouble(code: "broken", message: "Warden could not answer.") }
        if let code = answer["error"] as? String { throw Trouble(code: code, message: answer["message"] as? String ?? "") }
        return answer
    }

    /// Makes the requests a command asks for until it is done, then stores what changed.
    func finish(_ answer: Fields) async throws {
        var answer = answer
        while let send = answer["send"] as? Fields {
            guard let url = URL(string: send["url"] as? String ?? "") else { throw Trouble(code: "bad_address", message: "The server's address is not valid.") }
            var request = URLRequest(url: url)
            request.httpMethod = send["method"] as? String
            request.httpBody = (send["body"] as? String)?.data(using: .utf8)
            for (name, value) in send["headers"] as? [String: String] ?? [:] { request.setValue(value, forHTTPHeaderField: name) }
            let (body, response): (Data, URLResponse)
            do { (body, response) = try await web.data(for: request) } catch { throw Trouble(code: "offline", message: "Warden can't reach your server. Try again when it is reachable.") }
            answer = try ask("reply", ["ticket": send["ticket"] ?? 0, "status": (response as? HTTPURLResponse)?.statusCode ?? 0, "body": String(decoding: body, as: UTF8.self)])
        }
        guard let account = answer["save"] as? String else { return }
        try Data(account.utf8).write(to: file, options: .atomic)
        readAt = changedAt
        let identities = try JSONSerialization.data(withJSONObject: ask("identities"))
        identities.withUnsafeBytes { warden_save_identities($0.baseAddress, $0.count) }
    }
}

extension Data {
    var base64url: String { base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "") }

    init?(base64url text: Any?) {
        guard let text = text as? String else { return nil }
        let plain = text.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        self.init(base64Encoded: plain.padding(toLength: (plain.count + 3) / 4 * 4, withPad: "=", startingAt: 0))
    }
}
