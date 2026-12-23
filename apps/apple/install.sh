#!/bin/bash
# Builds Warden and installs it on this Mac or the paired iPhone: ./install.sh mac | iphone [name or UDID]
# Run it in Terminal: signing for the iPhone may need your answer to a keychain question.
set -euo pipefail
cd "$(dirname "$0")"

fail() { echo "$1" >&2 && exit 1; }

quit_warden() {
    pkill -f "^$installed/Contents/MacOS/Warden" || return 0
    for _ in {1..40}; do
        pgrep -fq "^$installed/Contents/MacOS/Warden" || return 0
        sleep 0.25
    done
    fail "Warden is still open. Quit it and try again."
}

install_mac() {
    local app installed=/Applications/Warden.app incoming=/Applications/.Warden.incoming.app
    echo "Building Warden for this Mac."
    app=$(./build.sh mac --release | tail -1)
    codesign --verify --deep --strict "$app"
    rm -rf "$incoming"
    ditto "$app" "$incoming"
    quit_warden
    rm -rf "$installed"
    mv "$incoming" "$installed"
    open "$installed"
    sleep 3
    pgrep -fq "^$installed/Contents/MacOS/Warden" || fail "Warden was installed but did not stay open."
    echo "Installed and opened $installed."
}

paired_iphones() {
    local list
    list=$(mktemp)
    xcrun devicectl list devices --json-output "$list" >/dev/null
    jq -r --arg wanted "$1" '.result.devices[]
        | select(.hardwareProperties.deviceType == "iPhone" and .hardwareProperties.reality == "physical" and .connectionProperties.pairingState == "paired")
        | select($wanted == "" or .hardwareProperties.udid == $wanted or .deviceProperties.name == $wanted)
        | .hardwareProperties.udid + " " + .deviceProperties.name' "$list"
    rm "$list"
}

install_iphone() {
    local found phone app
    found=$(paired_iphones "$1")
    [[ -n $found ]] || fail "No paired iPhone found. Connect it with a cable, unlock it and trust this Mac."
    [[ $(wc -l <<<"$found") -eq 1 ]] || fail "Several iPhones are paired. Name one of them:"$'\n'"$found"
    phone=${found%% *}
    echo "Building Warden for ${found#* }. Allow codesign to use your key if macOS asks."
    app=$(WARDEN_SIGNING=${WARDEN_SIGNING:-team} WARDEN_DESTINATION="id=$phone" \
        WARDEN_XCODE_FLAGS="-allowProvisioningUpdates -allowProvisioningDeviceRegistration" ./build.sh iphone --release | tail -1)
    xcrun devicectl device install app --device "$phone" "$app" >/dev/null
    echo "Installed. A free Apple account's app opens for 7 days, then run this again."
    xcrun devicectl device process launch --device "$phone" com.ograbek.warden >/dev/null 2>&1 \
        || echo "It did not open by itself. Unlock the iPhone. The first time, also trust the certificate in Settings, General, VPN & Device Management."
}

case ${1:-} in
mac) install_mac ;;
iphone) install_iphone "${2:-}" ;;
*) fail "Usage: ./install.sh mac | iphone [name or UDID]" ;;
esac
