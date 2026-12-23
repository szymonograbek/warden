import XCTest

/// Runs in order after PhoneTests, with ui_tests/site served at `site`.
final class AutoFillTests: WardenCase {
    let login = "Apple site login"
    let site = ProcessInfo.processInfo.environment["WARDEN_SITE"] ?? ""
    let passkeys = XCUIApplication(bundleIdentifier: "com.apple.AuthenticationServicesUI")
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")

    override var front: XCUIApplication { safari }

    func test1TurnOn() {
        Face.enrol(true)
        let settings = XCUIApplication(bundleIdentifier: "com.apple.Preferences")
        settings.launch()
        settings.descendants(matching: .any)["General"].firstMatch.tap()
        sleep(1)
        settings.descendants(matching: .any)["AutoFill & Passwords"].firstMatch.tap()
        XCTAssertTrue(provider("Warden", in: settings).waitForExistence(timeout: 10))
        turn("Warden", on: true, in: settings)
        turn("Passwords,", on: false, in: settings)
        shot("30-settings", of: settings)
    }

    private func provider(_ name: String, in settings: XCUIApplication) -> XCUIElement {
        settings.switches.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
    }

    private func turn(_ name: String, on wanted: Bool, in settings: XCUIApplication) {
        let choice = provider(name, in: settings)
        if (choice.value as? String == "1") != wanted { choice.switches.firstMatch.tap() }
        sleep(1)
        XCTAssertEqual(choice.value as? String, wanted ? "1" : "0")
    }

    func test2SaveLogin() {
        app.launch()
        showFace()
        open()
        if element(login).waitForExistence(timeout: 3) { sleep(3); return }
        tap("New item")
        tap("Login")
        tap("Name")
        type(login)
        tapField("username")
        type("apple@example.com")
        tapField("password")
        type("Apple-secret-1")
        tapField("one-time password secret")
        type("JBSWY3DPEHPK3PXP")
        tapField("https://example.com")
        type(site)
        shot("31-new-login", of: app)
        tap("Save")
        see("Edit", within: 20)
        shot("32-saved-login", of: app)
        sleep(3)
    }

    func test3FillPassword() {
        visit()
        choose("Site username")
        suggestion("apple@example.com")
        shot("33-suggestion")
        fillSuggested()
        showFace()
        says("apple@example.com / Apple-secret-1", after: "Show what was filled")
        shot("35-filled")
        visit(again: true)
        choose("Site username")
        suggestion("apple@example.com")
        fillSuggested()
        showFace()
        says("apple@example.com / Apple-secret-1", after: "Show what was filled")
    }

    func test4FillCode() {
        visit()
        choose("Site code")
        sleep(3)
        shot("36-code-suggestion")
        fillSuggested()
        showFace()
        sleep(3)
        XCTAssertEqual((safari.textFields["Site code"].value as? String)?.count, 6)
        shot("37-code-filled")
    }

    func test5ChooseFromList() {
        visit()
        choose("Site username")
        suggestion("apple@example.com")
        if safari.buttons["Close"].exists { safari.buttons["Close"].tap() }
        safari.buttons.matching(NSPredicate(format: "label IN {'Passwords', 'Password Auto-fill'}")).firstMatch.tap()
        if safari.buttons["Warden…"].waitForExistence(timeout: 2) { safari.buttons["Warden…"].tap() } else if safari.buttons["Warden"].exists { safari.buttons["Warden"].tap() }
        showFace()
        sleep(2)
        shot("38-list")
        let search = safari.searchFields.firstMatch
        search.tap()
        search.typeText("web")
        sleep(1)
        shot("39-search")
        suggestion("From the web vault").tap()
        says("testuser@example.com", after: "Show what was filled")
    }

    func test6CreatePasskey() {
        visit()
        safari.buttons["Create a passkey"].tap()
        shot("40-create-passkey")
        goOn()
        showFace()
        sleep(2)
        shot("41-where-to-save", of: passkeys)
        suggestion(login, in: passkeys).tap()
        suggestion("Passkey created")
        shot("42-passkey-created")
    }

    func test7UsePasskey() {
        visit()
        safari.buttons["Use a passkey"].tap()
        sleep(3)
        shot("43-use-passkey")
        goOn()
        showFace()
        suggestion("Signed in with a passkey as apple-test")
        shot("44-passkey-used")
    }

    private func goOn() {
        let button = passkeys.descendants(matching: .any)["ASAuthorizationControllerContinueButton"].firstMatch
        XCTAssertTrue(button.waitForExistence(timeout: 10), "no passkey sheet")
        button.tap()
    }

    /// iOS shows either a sheet with a button or a suggestion above the keyboard.
    private func fillSuggested() {
        let fill = safari.buttons["Fill Password"].firstMatch
        if fill.exists { fill.tap() } else { suggestion("apple@example.com").tap() }
    }

    @discardableResult
    private func suggestion(_ text: String, in place: XCUIApplication? = nil) -> XCUIElement {
        let found = (place ?? safari).descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
        XCTAssertTrue(found.waitForExistence(timeout: 10), "no suggestion with \(text)")
        return found
    }

    private func says(_ text: String, after button: String) {
        let answer = safari.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
        for _ in 0..<5 where !answer.exists {
            safari.buttons[button].tap()
            _ = answer.waitForExistence(timeout: 2)
        }
        XCTAssertTrue(answer.exists, "the page does not say \(text)")
    }

    private func isReady(_ field: String) -> Bool {
        let isFocused = safari.textFields[field].value(forKey: "hasKeyboardFocus") as? Bool ?? false
        return isFocused && (safari.keyboards.firstMatch.exists || safari.buttons["Fill Password"].exists)
    }

    /// Safari can offer a password before any field is touched, and its first page in a new simulator can take the focus and show nothing.
    private func choose(_ field: String) {
        if safari.buttons["Fill Password"].exists { safari.buttons["Close"].tap() }
        _ = safari.buttons["Fill Password"].waitForNonExistence(timeout: 5)
        for _ in 0..<3 where !isReady(field) {
            safari.textFields[field].tap()
            for _ in 0..<10 where !isReady(field) { usleep(500_000) }
        }
        XCTAssertTrue(isReady(field), "neither a keyboard nor a sheet for \(field)")
    }

    /// Warden's AutoFill ends with Safari, and stays unlocked for a while when Safari goes on.
    func visit(again: Bool = false) {
        if !again { safari.terminate() }
        safari.open(URL(string: site)!)
        XCTAssertTrue(safari.textFields["Site username"].waitForExistence(timeout: 15))
        sleep(1)
    }
}
