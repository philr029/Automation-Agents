#!/bin/sh
# Runs after the program is removed.
rm -rf /var/lib/sentinelpatch
if getent passwd sentinelpatch >/dev/null; then userdel sentinelpatch >/dev/null 2>&1 || true; fi
if getent group sentinelpatch >/dev/null; then groupdel sentinelpatch >/dev/null 2>&1 || true; fi
if [ -d /run/systemd/system ]; then systemctl daemon-reload || true; fi
