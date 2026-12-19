#!/bin/bash
# Offline build with Apple's Command Line Tools. CMake is optional.
set -euo pipefail
cd "$(dirname "$0")"

if [[ "$(uname -s)" != Darwin ]]; then
    echo "Для сборки Orbit.app требуется macOS. На Linux доступна сборка через CMake." >&2
    exit 1
fi
if ! /usr/bin/xcrun --sdk macosx --find clang++ >/dev/null 2>&1; then
    echo "Установите инструменты Apple командой xcode-select --install и повторите сборку." >&2
    exit 1
fi
if [[ $# -gt 1 || ( $# -eq 1 && "${1:-}" != "--run" ) ]]; then
    echo "Использование: bash ./Build.command [--run]" >&2
    exit 2
fi

out="$PWD/build-macos"
mkdir -p "$out"
stage="$(mktemp -d "$out/.orbit.XXXXXX")"
trap 'rm -rf -- "$stage"' EXIT
app="$stage/Orbit.app"
mkdir -p "$app/Contents/MacOS"

sources=()
for source in src/*.cpp; do
    if [[ "$source" != src/server.cpp ]]; then sources+=("$source"); fi
done
echo "Собираю Orbit для macOS на Apple Silicon…"
/usr/bin/xcrun --sdk macosx clang++ -std=c++20 -O2 -fblocks -DNDEBUG \
    -arch arm64 -mmacosx-version-min=12.0 -Isrc -isystem third_party \
    "${sources[@]}" -framework AppKit -framework WebKit -lobjc \
    -o "$app/Contents/MacOS/Orbit"

echo "Проверяю ресурсы и локальную подпись…"
/usr/bin/ditto --noextattr --norsrc assets "$app/Contents/Resources"
/usr/bin/ditto --noextattr --norsrc packaging/Info.plist "$app/Contents/Info.plist"
/usr/bin/plutil -lint "$app/Contents/Info.plist"
for asset in index.html bridge.js city.json Orbit.icns; do
    if [[ ! -s "$app/Contents/Resources/$asset" ]]; then
        echo "Не хватает ресурса $asset. Распакуйте весь архив с исходниками." >&2
        exit 1
    fi
done
/usr/bin/xcrun lipo "$app/Contents/MacOS/Orbit" -verify_arch arm64
/usr/bin/codesign --force --sign - --timestamp=none "$app"
/usr/bin/codesign --verify --strict --verbose=2 "$app"

dest="$out/Orbit.app"
if [[ -e "$dest" ]]; then mv "$dest" "$stage/previous.app"; fi
mv "$app" "$dest"
echo "Готово — $dest"
if [[ $# -eq 1 ]]; then /usr/bin/open "$dest"; fi
