#!/usr/bin/env bash
# Builds every agent file and signs the list. Run it on the machine that holds the release key, never on the web server.
#   build/release.sh VERSION KEYFILE [OUTPUT_FOLDER]
# Optional: WINDOWS_CERT (a .pfx file) and WINDOWS_CERT_PASSWORD_FILE sign the Windows files. On a Mac, the pkg is built too.
set -euo pipefail
cd "$(dirname "$0")/.."
version=${1:?version, such as 1.2.0} key=${2:?release key file} out=${3:-dist}
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "The version must look like 1.2.0" >&2; exit 1; }
pub=$(tr -d '\n' < "$key.pub"); mkdir -p "$out"; rm -f "$out"/sentinelpatch-agent-* "$out"/release.json*
mod=github.com/philr029/automation-agents/sentinelpatch/agent
sign_windows() { [ -z "${WINDOWS_CERT:-}" ] && return 0; osslsigncode sign -pkcs12 "$WINDOWS_CERT" -readpass "$WINDOWS_CERT_PASSWORD_FILE" -h sha256 -n "SentinelPatch Agent" -ts "${TIMESTAMP_URL:-http://timestamp.digicert.com}" -in "$1" -out "$1.signed" && mv "$1.signed" "$1"; }
pids=()
for t in windows/amd64 windows/arm64 linux/amd64 linux/arm64 darwin/amd64 darwin/arm64; do
  os=${t%/*} arch=${t#*/} f=$out/sentinelpatch-agent-$os-$arch; [ "$os" = windows ] && f=$f.exe
  CGO_ENABLED=0 GOOS=$os GOARCH=$arch go build -trimpath -buildvcs=false -ldflags "-s -w -X main.Version=$version -X $mod/internal/release.PublicKey=$pub" -o "$f" ./cmd/sentinelpatch-agent & pids+=($!)
done
for p in "${pids[@]}"; do wait "$p"; done
for a in amd64 arm64; do sign_windows "$out/sentinelpatch-agent-windows-$a.exe"; done
if command -v wixl >/dev/null; then wixl -a x64 -D Version="$version" -D Exe="$out/sentinelpatch-agent-windows-amd64.exe" -o "$out/sentinelpatch-agent-windows-amd64.msi" build/windows/agent.wxs; sign_windows "$out/sentinelpatch-agent-windows-amd64.msi"; else echo "wixl is not installed, so there is no MSI (apt install wixl)" >&2; fi
if command -v rpmbuild >/dev/null && command -v dpkg-deb >/dev/null; then for a in amd64 arm64; do build/linux/package.sh "$out/sentinelpatch-agent-linux-$a" "$a" "$version" "$out" >/dev/null; done; else echo "dpkg-deb and rpmbuild are needed for the Linux packages" >&2; fi
if [ "$(uname)" = Darwin ]; then for a in amd64 arm64; do build/macos/package.sh "$out/sentinelpatch-agent-darwin-$a" "$a" "$version" "$out"; done; else echo "The macOS installer needs a Mac: build/macos/package.sh" >&2; fi
go run ./cmd/sentinelpatch-release sign "$key" "$version" "$out"
