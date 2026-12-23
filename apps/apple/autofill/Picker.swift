import SwiftUI

private let green = Color(red: 0.043, green: 0.478, blue: 0.42)

private let lightGreen = Color(red: 0.333, green: 0.761, blue: 0.682)

/// Unlocks when it has to, then lets the person choose.
struct Picker: View {
    @StateObject var request: Request
    @State private var search = ""
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        NavigationStack {
            Group {
                switch request.stage {
                case .locked: PasswordForm(title: request.title, detail: "Enter your master password to unlock Warden.", action: "Unlock", request: request) { await request.unlock(password: $0) }
                case .confirming(let name, _): PasswordForm(title: "Confirm it is you", detail: "\(name) asks for your master password each time.", action: "Fill", request: request) { await request.confirm(password: $0) }
                case .choosing(let entries): choices(entries)
                case .saving(let entries): places(entries)
                }
            }
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { request.cancel() } } }
        }
        .tint(scheme == .dark ? lightGreen : green)
    }

    private func choices(_ entries: [Request.Entry]) -> some View {
        let wanted = entries.filter { search.isEmpty || "\($0.name) \($0.username)".localizedCaseInsensitiveContains(search) }
        return List {
            section("Passkeys", wanted.filter { $0.passkey != nil })
            section("For this site", wanted.filter { $0.passkey == nil && $0.isForSite })
            section("Everything else", wanted.filter { !$0.isForSite })
            trouble
        }
        .overlay { if wanted.isEmpty { ContentUnavailableView(search.isEmpty ? "Nothing to fill" : "Nothing matches “\(search)”", systemImage: "key", description: Text("Logins you save in Warden show up here.")) } }
        .searchable(text: $search, prompt: "Search")
        .navigationTitle(request.title)
        .disabled(request.isWorking)
    }

    @ViewBuilder private func section(_ title: String, _ entries: [Request.Entry]) -> some View {
        if !entries.isEmpty { Section(title) { ForEach(entries) { entry in row(entry) { await request.choose(entry) } } } }
    }

    private func places(_ entries: [Request.Entry]) -> some View {
        List {
            Section("For \(request.newPasskeySite ?? "this site")") { Button { Task { await request.savePasskey(in: nil) } } label: { Label("Save as a new login", systemImage: "plus.circle.fill").frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle()) } }.textCase(nil)
            if !entries.isEmpty { Section("Or add it to") { ForEach(entries) { entry in row(entry) { await request.savePasskey(in: entry) } } } }
            trouble
        }
        .overlay { if request.isWorking { ProgressView() } }
        .navigationTitle(request.title)
        .disabled(request.isWorking)
    }

    private func row(_ entry: Request.Entry, _ action: @escaping () async -> Void) -> some View {
        Button { Task { await action() } } label: {
            HStack(spacing: 12) {
                Image(systemName: entry.passkey == nil ? "key.fill" : "person.badge.key.fill").font(.system(size: 14)).foregroundStyle(.white).frame(width: 34, height: 34).background(green, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                VStack(alignment: .leading, spacing: 1) {
                    Text(entry.name).foregroundStyle(.primary)
                    if !entry.username.isEmpty { Text(entry.username).font(.subheadline).foregroundStyle(.secondary) }
                }
                Spacer(minLength: 0)
            }
            .lineLimit(1)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(entry.username.isEmpty ? entry.name : "\(entry.name), \(entry.username)")
    }

    @ViewBuilder private var trouble: some View { if let problem = request.problem { Text(problem).foregroundStyle(.red) } }
}

private struct PasswordForm: View {
    let title: String
    let detail: String
    let action: String
    @ObservedObject var request: Request
    let submit: (String) async -> Void
    @State private var password = ""
    @FocusState private var isTyping: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Image(systemName: "lock.fill").font(.system(size: 24)).foregroundStyle(.white).frame(width: 56, height: 56).background(green, in: RoundedRectangle(cornerRadius: 15, style: .continuous))
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.title2.weight(.semibold))
                Text(detail).font(.subheadline).foregroundStyle(.secondary)
            }
            SecureField("Master password", text: $password).textFieldStyle(.roundedBorder).controlSize(.large).focused($isTyping).onSubmit(send)
            if let problem = request.problem { Label(problem, systemImage: "exclamationmark.circle.fill").font(.subheadline).foregroundStyle(.red) }
            Button(action: send) { Text(request.isWorking ? "One moment…" : action).frame(maxWidth: .infinity) }.buttonStyle(.borderedProminent).tint(green).controlSize(.large).disabled(password.isEmpty || request.isWorking)
            if case .locked = request.stage, let biometrics = request.biometrics {
                Button { Task { await request.start() } } label: { Text("Use \(biometrics)").frame(maxWidth: .infinity) }.buttonStyle(.bordered).controlSize(.large).disabled(request.isWorking)
            }
            Spacer(minLength: 0)
        }
        .padding(24)
        .frame(maxWidth: 420)
        .onChange(of: request.problem) { if request.problem != nil { password = "" ; isTyping = true } }
        .task { if request.biometrics == nil { isTyping = true } }
    }

    private func send() { if !password.isEmpty { Task { await submit(password) } } }
}
