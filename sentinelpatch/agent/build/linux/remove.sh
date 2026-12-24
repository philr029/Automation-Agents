#!/bin/sh
# Stops the service and gives up this device's identity before the program is removed. Not used for upgrades.
if [ -d /run/systemd/system ]; then systemctl disable --now sentinelpatch-agent.service >/dev/null 2>&1 || true; fi
timeout 60 /usr/bin/sentinelpatch-agent unenrol || true
