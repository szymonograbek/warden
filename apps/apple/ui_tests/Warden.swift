import XCTest

struct Account {
    static let server = "https://localhost:35391"
    static let email = "warden-test@example.com"
    static let password = "correct horse battery staple 42"
}

class WardenCase: XCTestCase {
    let app = XCUIApplication()

    override func setUp() { continueAfterFailure = false }

    override func tearDown() {
        if let run = testRun, run.failureCount > 0 {
            shot("failed-\(name.filter(\.isLetter))")
            print(XCUIApplication(bundleIdentifier: "com.ograbek.warden").debugDescription)
        }
    }

    func shot(_ name: String) {
        let picture = XCUIScreen.main.screenshot()
        let kept = XCTAttachment(screenshot: picture)
        kept.name = name
        kept.lifetime = .keepAlways
        add(kept)
        guard let folder = ProcessInfo.processInfo.environment["WARDEN_SHOTS"] else { return }
        try? picture.pngRepresentation.write(to: URL(fileURLWithPath: folder).appendingPathComponent("\(name).png"))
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

    func gone(_ label: String, within seconds: TimeInterval = 15, line: UInt = #line) {
        XCTAssertTrue(element(label).waitForNonExistence(timeout: seconds), "\(label) is still there", line: line)
    }

    func type(_ text: String) { app.typeText(text) }
}
