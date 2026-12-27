#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
name=Beat-Buddy-v1.1.0-macOS-beta
root="$work/$name"
mkdir -p "$work/sdk"
sdk=4f547e8e102b47de4a8b8aaf343c73b700786372
curl -fsSL --retry 3 "https://codeload.github.com/steinbergmedia/vst3_pluginterfaces/tar.gz/$sdk" -o "$work/sdk.tgz"
mkdir "$work/sdk/pluginterfaces"
tar -xzf "$work/sdk.tgz" --strip-components=1 -C "$work/sdk/pluginterfaces"
node mac/package.mjs "$root"
chmod 755 "$root/Start Beat Buddy.command"
bundle="$root/BeatBuddy.vst3"
bin="$bundle/Contents/MacOS/BeatBuddy"
mkdir -p "$bundle/Contents/MacOS" "$bundle/Contents/Resources"
cp -R "$root/Studio" "$bundle/Contents/Resources/"
cp "$work/sdk/pluginterfaces/LICENSE.txt" "$bundle/Contents/Resources/VST3-LICENSE.txt"
cp mac/Info.plist "$bundle/Contents/"
plutil -lint "$bundle/Contents/Info.plist"
flags=(-std=c++17 -mmacosx-version-min=13.0 -O2 -fobjc-arc -I"$work/sdk" -framework Cocoa -framework WebKit -x objective-c++)
clang++ "${flags[@]}" -arch arm64 -arch x86_64 -bundle -fvisibility=hidden native-plugin/instrument/Instrument.cpp -o "$bin"
lipo "$bin" -verify_arch arm64 x86_64
lipo -archs "$bin"
codesign --force --sign - "$bundle"
codesign --verify --strict --verbose "$bundle"
clang++ "${flags[@]}" native-plugin/instrument/Check.cpp -o "$work/check"
"$work/check" "$bin" --editor
node mac/check.mjs "$root"
out="${1:-$work}"
mkdir -p "$out"
ditto -c -k --keepParent --norsrc "$root" "$out/$name.zip"
shasum -a 256 "$out/$name.zip"
