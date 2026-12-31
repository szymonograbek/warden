#!/bin/bash
# Builds Warden for one place: ./build.sh mac | simulator | iphone [--release]
# WARDEN_SIGNING picks a file in signing/: local (default), team or member.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out=$(cd "$here/../.." && pwd)/build/apple
place=${1:?mac, simulator or iphone}
config=Debug
[[ ${2:-} == --release ]] && config=Release
export WARDEN_SIGNING=${WARDEN_SIGNING:-local}

case $place in
mac) target=macos-arm64 sdk=macosx scheme=WardenMac entry=apple.mac destination='generic/platform=macOS' ;;
simulator) target=ios-sim-arm64 sdk=iphonesimulator action=build-for-testing suffix=-iphonesimulator scheme=WardenPhone entry=apple.phone destination='generic/platform=iOS Simulator' ;;
iphone) target=ios-arm64 sdk=iphoneos suffix=-iphoneos scheme=WardenPhone entry=apple.phone destination='generic/platform=iOS' ;;
*) echo "unknown place: $place" >&2 && exit 2 ;;
esac

cd "$here/../.."
blood pkg fetch >/dev/null
ui=$(sed -n '/name: "ui"/,/}/s/.*hash: "blake3:\([^"]*\)".*/\1/p' package.lock | head -1)
mkdir -p "$out/$sdk"
blood build bridge --emit staticlib --target "$target" -o "$out/$sdk/libwardenbridge.a"
ln -sfn "$HOME/.cache/blood/v1/pkgs/$ui" "$out/ui"
if [[ $place == mac ]]; then
    blood build "$entry" --emit cdylib --target "$target" -o "$out/$sdk/libwarden.dylib"
    blood build warden.main --target "$target" -o "$out/$sdk/warden"
    codesign --force --sign - --identifier com.ograbek.warden.agent --options runtime "$out/$sdk/warden" 2>/dev/null
    install_name_tool -id @rpath/libwarden.dylib "$out/$sdk/libwarden.dylib" 2>/dev/null
else
    blood build "$entry" --emit staticlib --target "$target" --emit-header "$out/$sdk/BloodApp.h" -o "$out/$sdk/libwarden.a"
fi

cd "$here"
xcodegen generate --quiet
xcodebuild -quiet -project Warden.xcodeproj -scheme "$scheme" -configuration $config -destination "${WARDEN_DESTINATION:-$destination}" \
    -derivedDataPath "$out/xcode" ${WARDEN_XCODE_FLAGS:-} ${action:-build}
echo "$out/xcode/Build/Products/$config${suffix:-}/Warden.app"
