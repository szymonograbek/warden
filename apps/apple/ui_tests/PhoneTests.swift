import XCTest

/// Runs in order against the test server: each test starts from what the one before it left.
final class PhoneTests: WardenCase {
    let made = "Apple iPhone login"

    override class func setUp() { Face.enrol(false) }

    func test01SignIn() {
        app.launch()
        if element("Unlock").waitForExistence(timeout: 3) { return }
        shot("01-welcome")
        tap("Server address")
        type(Account.server)
        shot("02-typing-server")
        tap("Email")
        type(Account.email)
        tap("Master password")
        type(Account.password)
        shot("03-ready-to-sign-in")
        tap("Sign in")
        see("All items", within: 40)
        see("From the web vault")
        shot("04-list")
    }

    func test02LookAround() {
        open()
        tap("From the web vault")
        see("Copy password")
        shot("05-item")
        tap("Show")
        see("Hide")
        shot("06-revealed")
        tap("Copy username")
        shot("07-copied")
        swipeBack()
        see("All items")
        tap("Search")
        type("passp")
        gone("From the web vault")
        see("Test Passport")
        shot("08-search")
        tap("Clear search")
        element("Search").press(forDuration: 0.9)
        let paste = app.descendants(matching: .any)["Paste"].firstMatch
        XCTAssertTrue(paste.waitForExistence(timeout: 5))
        shot("09-paste-menu")
        paste.tap()
        XCTAssertEqual(see("Search").value as? String, "testuser@example.com")
        tap("Clear search")
        tap("Show sidebar")
        see("Lock")
        shot("10-sidebar")
        tap("All items")
    }

    func test03CreateEditTrash() {
        open()
        tap("New item")
        see("Login")
        shot("11-new-item")
        tap("Login")
        tap("Name")
        type(made)
        tapField("username")
        type("apple@example.com")
        shot("12-editor")
        tap("Generate password")
        shot("13-generator")
        tap("Save")
        see("Edit", within: 20)
        shot("14-saved")
        tap("Edit")
        tapField("username")
        type(".changed")
        tap("Save")
        see("Edit", within: 20)
        shot("15-edited")
        tap("Move to trash")
        gone(made)
        shot("16-trashed")
    }

    func test04LockAndHide() {
        open()
        XCUIDevice.shared.appearance = .dark
        sleep(2)
        shot("17-list-dark")
        tap("From the web vault")
        see("Copy password")
        shot("18-item-dark")
        tap("Edit")
        see("Save")
        shot("18b-editor-dark")
        tap("Cancel")
        tap("Back to the list")
        openSwitcher()
        shot("19-switcher")
        app.activate()
        tap("Show sidebar")
        see("Lock")
        shot("20-sidebar-dark")
        tap("Lock")
        see("Unlock")
        shot("21-locked-dark")
        XCUIDevice.shared.appearance = .light
        sleep(2)
        shot("22-locked")
        open()
    }

    func test05Offline() {
        app.terminate()
        open()
        see("From the web vault")
        tap("Show sidebar")
        see("Offline", within: 40)
        shot("23-offline")
    }

    func test06StaysOpen() {
        open()
        app.terminate()
        app.launch()
        see("All items", within: 10)
        shot("24-open-after-restart")
        XCUIDevice.shared.press(.home)
        sleep(2)
        app.activate()
        see("All items", within: 5)
        tap("Show sidebar")
        tap("Lock")
        see("Unlock")
        app.terminate()
        app.launch()
        see("Unlock")
        shot("25-locked-after-restart")
        open()
    }

    func test07FaceID() {
        Face.enrol(true)
        app.terminate()
        app.launch()
        see("All items")
        tap("Show sidebar")
        tap("Lock")
        see("Use Face ID")
        shot("26-locked-face-id")
        tap("Use Face ID")
        allowFace()
        sleep(1)
        shot("27-face-id")
        Face.show(right: false)
        sleep(2)
        shot("28-face-id-refused")
        let retry = springboard.buttons["Try Face ID Again"].firstMatch
        if retry.waitForExistence(timeout: 3) { retry.tap(); sleep(1) }
        Face.show(right: true)
        see("All items", within: 15)
        shot("29-opened-by-face-id")
        tap("Show sidebar")
        tap("Lock")
        see("Use Face ID")
        app.terminate()
        app.launch()
        sleep(2)
        shot("30-launched-with-face-id")
        Face.show(right: true)
        see("All items", within: 15)
    }

    func test08NewFace() {
        Face.enrol(false)
        app.terminate()
        app.launch()
        see("All items")
        tap("Show sidebar")
        tap("Lock")
        see("Unlock")
        XCTAssertFalse(element("Use Face ID").exists)
        shot("31-no-face-left")
        open()
    }

    let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    func allowFace() {
        let allow = springboard.buttons["Allow"].exists ? springboard.buttons["Allow"] : springboard.buttons["OK"]
        if allow.waitForExistence(timeout: 3) { allow.tap() }
    }

    func swipeBack() {
        let from = app.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0.5))
        from.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.7, dy: 0.5)))
    }

    func openSwitcher() {
        let from = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.999))
        from.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)), withVelocity: .slow, thenHoldForDuration: 1)
        sleep(1)
    }
}
