import XCTest

struct Account {
    static let server = "https://localhost:35391"
    static let email = "warden-test@example.com"
    static let password = "correct horse battery staple 42"
}

class WardenCase: XCTestCase {
    let app = XCUIApplication()

    /// Where a picture's element tree comes from.
    var front: XCUIApplication { app }

    override func setUp() { continueAfterFailure = false }

    override func tearDown() {
        if let run = testRun, run.failureCount > 0 {
            shot("failed-\(name.filter(\.isLetter))")
        }
    }

    func shot(_ name: String, of place: XCUIApplication? = nil) {
        let picture = XCUIScreen.main.screenshot()
        let kept = XCTAttachment(screenshot: picture)
        kept.name = name
        kept.lifetime = .keepAlways
        add(kept)
        guard let folder = ProcessInfo.processInfo.environment["WARDEN_SHOTS"] else { return }
        let file = URL(fileURLWithPath: folder).appendingPathComponent(name)
        try? picture.pngRepresentation.write(to: file.appendingPathExtension("png"))
        try? (place ?? front).debugDescription.write(to: file.appendingPathExtension("txt"), atomically: true, encoding: .utf8)
    }

    /// The app draws its own controls, so they are all plain elements with a label.
    func element(_ label: String, in place: XCUIApplication? = nil) -> XCUIElement {
        (place ?? app).descendants(matching: .any).matching(NSPredicate(format: "label == %@ OR label BEGINSWITH %@", label, label + ",")).firstMatch
    }

    @discardableResult
    func see(_ label: String, within seconds: TimeInterval = 15, line: UInt = #line) -> XCUIElement {
        let found = element(label)
        XCTAssertTrue(found.waitForExistence(timeout: seconds), "no \(label)", line: line)
        return found
    }

    func tap(_ label: String, line: UInt = #line) {
        see(label, line: line).coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    }

    /// A field shares its label with the words above it and comes after them.
    func tapField(_ label: String, line: UInt = #line) {
        see(label, line: line)
        let fields = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", label))
        fields.element(boundBy: fields.count - 1).coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    }

    func gone(_ label: String, within seconds: TimeInterval = 15, line: UInt = #line) {
        XCTAssertTrue(element(label).waitForNonExistence(timeout: seconds), "\(label) is still there", line: line)
    }

    func type(_ text: String) {
        let tip = app.buttons["Continue"]
        if app.keyboards.firstMatch.waitForExistence(timeout: 5), tip.exists { tip.tap() }
        app.typeText(text)
    }

    func showFace() {
        let allow = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Allow"]
        if allow.waitForExistence(timeout: 2) { allow.tap() }
        sleep(1)
        Face.show(right: true)
    }

    func open() {
        if app.state != .runningForeground { app.launch() }
        if element("Unlock").waitForExistence(timeout: 3) {
            tap("Master password")
            type(Account.password)
            tap("Unlock")
        }
        see("All items", within: 30)
    }
}
