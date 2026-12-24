#!/bin/sh
# Runs after the package files are in place, for both deb and rpm.
set -e
getent group sentinelpatch >/dev/null || groupadd --system sentinelpatch
getent passwd sentinelpatch >/dev/null || useradd --system --gid sentinelpatch --home-dir /var/lib/sentinelpatch --no-create-home --shell /usr/sbin/nologin --comment "SentinelPatch Agent" sentinelpatch
install -d -m 0700 -o sentinelpatch -g sentinelpatch /var/lib/sentinelpatch
if [ -d /run/systemd/system ]; then
  systemctl daemon-reload
  systemctl enable sentinelpatch-agent.service >/dev/null 2>&1 || true
  systemctl restart sentinelpatch-agent.service || true
fi
echo "To join your organisation: sudo sentinelpatch-agent enrol --server https://your-service"
