import XCTest

/// Runs in order: each test starts from what the one before it left.
final class PhoneTests: WardenCase {
    func test01SignIn() {
        app.launch()
        shot("01-welcome")
        print(app.debugDescription)
        tap("Server address")
        type(Account.server)
        shot("02-typing-server")
        print(app.debugDescription)
    }
}
