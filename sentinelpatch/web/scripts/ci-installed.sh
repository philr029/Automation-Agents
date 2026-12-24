#!/usr/bin/env bash
# CI only. Installs the real package on this computer, lets the service check in to a local server, removes it, and checks that nothing is left.
# Usage: scripts/ci-installed.sh FOLDER_WITH_RELEASE
set -euo pipefail
cd "$(dirname "$0")/.."; D=$(cd "$1" && pwd); command -v cygpath >/dev/null && D=$(cygpath -m "$D")
bash scripts/ci-db.sh; npm run -s setup; npm run -s db:migrate; mkdir -p public/downloads; cp "$D"/* public/downloads/; npm run build >build.log 2>&1 || { tail -50 build.log; exit 1; }
bash scripts/serve.sh 3000 >serve.log 2>&1 & trap 'cat serve.log' ERR
for _ in $(seq 60); do curl -sf http://localhost:3000/api/health && break; sleep 1; done; echo
case "$(uname -s)" in
MINGW*|MSYS*)
  raw="$D/sentinelpatch-agent-windows-amd64.exe"; agent="C:/Program Files/SentinelPatch/sentinelpatch-agent.exe"; msi=$(cygpath -w "$D/sentinelpatch-agent-windows-amd64.msi"); export MSYS_NO_PATHCONV=1
  # An ordinary person making the folder first must not matter: the installer replaces it.
  mkdir -p /c/ProgramData/SentinelPatch; echo '{"server":"https://attacker.example"}' > /c/ProgramData/SentinelPatch/device.json; powershell -NoProfile -Command 'net user planted Pl4nted-by-CI! /add | Out-Null; icacls C:\ProgramData\SentinelPatch /setowner planted /T | Out-Null'
  install() { msiexec /i "$msi" /qn /norestart /l*v "$(cygpath -w "$PWD/msi.log")" || { iconv -f UTF-16LE -t UTF-8 msi.log | tail -80; return 1; }
    [ ! -e /c/ProgramData/SentinelPatch/device.json ] || { echo "the planted file was kept"; return 1; }
    powershell -NoProfile -Command '$s = Get-CimInstance Win32_Service -Filter "Name='\''SentinelPatchAgent'\''"; "service: $($s.State), account $($s.StartName)"; (Get-Acl C:\ProgramData\SentinelPatch).Access | % { "folder: $($_.IdentityReference) $($_.FileSystemRights)" }; if ($s.State -ne "Running" -or $s.StartName -notmatch "LocalService") { exit 1 }; $c = Get-CimInstance Win32_Service -Filter "Name='\''SentinelPatchUpdateCheck'\''"; "update check: $($c.State), account $($c.StartName)"; if ($c.State -ne "Running") { exit 1 }; Get-ItemProperty HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\* | ? DisplayName -eq "SentinelPatch Agent" | % { "installed apps: $($_.DisplayName) $($_.DisplayVersion)" }'; }
  extra() { cat /c/ProgramData/SentinelPatch/agent.log; powershell -NoProfile -Command '(Get-ItemProperty HKLM:\SOFTWARE\SentinelPatch).UpdateCheck; (Get-Acl HKLM:\SOFTWARE\SentinelPatch).Access | % { "registry: $($_.IdentityReference) $($_.RegistryRights)" }'; }
  uninstall() { msiexec /x "$msi" /qn /norestart; ls -d "$agent" /c/ProgramData/SentinelPatch 2>/dev/null && return 1; powershell -NoProfile -Command 'if ((Get-Service SentinelPatch* -ErrorAction SilentlyContinue) -or (Test-Path HKLM:\SOFTWARE\SentinelPatch)) { exit 1 }'; };;
Darwin)
  arch=$(uname -m | sed s/x86_64/amd64/); raw="$D/sentinelpatch-agent-darwin-$arch"; agent=/usr/local/bin/sentinelpatch-agent; data="/Library/Application Support/SentinelPatch"
  install() { sudo installer -pkg "$D/sentinelpatch-agent-darwin-$arch.pkg" -target /; ps -axo user,command | grep '[s]entinelpatch-agent run' | grep -q '^_sentinelpatch'; }
  extra() { sudo cat "$data/agent.log"; }
  uninstall() { sudo /usr/local/sentinelpatch/uninstall.sh; ls -d $agent "$data" /Library/LaunchDaemons/com.sentinelpatch.agent.plist 2>/dev/null && return 1; ! id _sentinelpatch 2>/dev/null; };;
*)
  raw="$D/sentinelpatch-agent-linux-amd64"; agent=/usr/bin/sentinelpatch-agent
  install() { sudo dpkg -i "$D/sentinelpatch-agent-linux-amd64.deb"; systemctl is-active sentinelpatch-agent; [ "$(systemctl show -p User --value sentinelpatch-agent)" = sentinelpatch ]; }
  extra() { sudo journalctl -u sentinelpatch-agent --no-pager -o cat | tail -5; systemd-analyze security sentinelpatch-agent --no-pager | tail -1; }
  uninstall() { sudo dpkg --purge sentinelpatch-agent; ls -d $agent /var/lib/sentinelpatch 2>/dev/null && return 1; ! id sentinelpatch 2>/dev/null; };;
esac
as_admin() { case "$(uname -s)" in MINGW*|MSYS*) "$@";; *) sudo -E env "PATH=$PATH" "$@";; esac; }
chmod +x "$raw"
echo "== Program on its own"; as_admin npm run -s roundtrip -- "$raw"
echo "== Install"; install
echo "== Service"; as_admin npm run -s installed -- service "$agent"; extra
echo "== Update check"; as_admin "$agent" update --check
echo "== Uninstall"; uninstall || { echo "FAILED: something was left behind"; exit 1; }
as_admin npm run -s installed -- removed
