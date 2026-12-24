#!/bin/sh
# Removes the SentinelPatch agent completely. Run it with sudo.
[ "$(id -u)" = 0 ] || { echo "Run this with sudo." >&2; exit 1; }
launchctl bootout system/com.sentinelpatch.agent >/dev/null 2>&1
/usr/local/bin/sentinelpatch-agent unenrol
rm -f /Library/LaunchDaemons/com.sentinelpatch.agent.plist /usr/local/bin/sentinelpatch-agent
rm -rf "/Library/Application Support/SentinelPatch" /usr/local/sentinelpatch
dscl . -delete /Users/_sentinelpatch >/dev/null 2>&1
dscl . -delete /Groups/_sentinelpatch >/dev/null 2>&1
pkgutil --forget com.sentinelpatch.agent >/dev/null 2>&1
echo "SentinelPatch Agent has been removed."
