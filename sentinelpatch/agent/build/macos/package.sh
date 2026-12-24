#!/usr/bin/env bash
# Builds the macOS installer. It needs a Mac. Usage: package.sh PROGRAM ARCH VERSION OUTPUT_FOLDER
# Set MAC_APP_IDENTITY and MAC_INSTALLER_IDENTITY to sign it with your Apple Developer ID certificates.
set -euo pipefail
exe=$1 arch=$2 version=$3 out=$4 here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT; r=$work/root
mkdir -p "$r/usr/local/bin" "$r/usr/local/sentinelpatch" "$r/Library/LaunchDaemons" "$work/scripts"
install -m 0755 "$exe" "$r/usr/local/bin/sentinelpatch-agent"; install -m 0755 "$here/uninstall.sh" "$r/usr/local/sentinelpatch/uninstall.sh"; install -m 0644 "$here/com.sentinelpatch.agent.plist" "$r/Library/LaunchDaemons/"; install -m 0755 "$here/postinstall" "$work/scripts/postinstall"
if [ -n "${MAC_APP_IDENTITY:-}" ]; then codesign --force --options runtime --timestamp --sign "$MAC_APP_IDENTITY" "$r/usr/local/bin/sentinelpatch-agent"; else codesign --force --sign - "$r/usr/local/bin/sentinelpatch-agent"; fi
pkgbuild --root "$r" --scripts "$work/scripts" --identifier com.sentinelpatch.agent --version "$version" --install-location / --ownership recommended ${MAC_INSTALLER_IDENTITY:+--sign "$MAC_INSTALLER_IDENTITY" --timestamp} "$out/sentinelpatch-agent-darwin-$arch.pkg"
