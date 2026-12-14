#!/bin/zsh
# Recompile le lanceur générique (universel arm64 + x86_64, macOS 11+) et le
# signe ad-hoc à l'intérieur d'un bundle modèle, puis copie le binaire signé
# dans site/launcher/ (c'est lui que le site met dans chaque .app).
set -euo pipefail
cd "$(dirname "$0")"
BUILD=build
OUT=../site/launcher
rm -rf "$BUILD" && mkdir -p "$BUILD" "$OUT"

for arch in arm64 x86_64; do
  swiftc -O -whole-module-optimization \
    -target "$arch-apple-macos11.0" \
    -framework AppKit -framework WebKit -framework UniformTypeIdentifiers \
    -runtime-compatibility-version none \
    -framework Carbon -framework ServiceManagement \
    main.swift menubar.swift -o "$BUILD/HTMLApp-$arch"
done
lipo -create "$BUILD/HTMLApp-arm64" "$BUILD/HTMLApp-x86_64" -output "$BUILD/HTMLApp"

# Bundle modèle : la signature d'un bundle contient deux « emplacements spéciaux »
# (empreinte de Info.plist et de _CodeSignature/CodeResources). Le site les
# remplace par les empreintes des vrais fichiers de chaque app générée.
T="$BUILD/Template.app/Contents"
mkdir -p "$T/MacOS" "$T/Resources/app"
cp "$BUILD/HTMLApp" "$T/MacOS/HTMLApp"
echo '<!doctype html><title>modèle</title>' > "$T/Resources/app/index.html"
cat > "$T/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>HTMLApp</string>
<key>CFBundleIdentifier</key><string>app.htmltoapp.launcher</string>
<key>CFBundleName</key><string>Template</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSMinimumSystemVersion</key><string>11.0</string>
</dict></plist>
PLIST
codesign --force --sign - --identifier app.htmltoapp.launcher "$BUILD/Template.app"
codesign --verify --deep --strict --verbose=2 "$BUILD/Template.app"

cp "$T/MacOS/HTMLApp" "$OUT/HTMLApp"
cp "$T/_CodeSignature/CodeResources" "$BUILD/CodeResources.template"
lipo -info "$OUT/HTMLApp"
ls -l "$OUT/HTMLApp"
