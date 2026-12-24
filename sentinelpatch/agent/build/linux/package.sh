#!/usr/bin/env bash
# Builds the deb and rpm from a finished Linux program. Usage: package.sh PROGRAM ARCH VERSION OUTPUT_FOLDER
set -euo pipefail
exe=$(realpath "$1") arch=$2 version=$3 out=$(realpath "$4") here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
body() { sed 1,2d "$here/$1"; }
root=$work/deb; install -D -m 0755 "$exe" "$root/usr/bin/sentinelpatch-agent"; install -D -m 0644 "$here/sentinelpatch-agent.service" "$root/lib/systemd/system/sentinelpatch-agent.service"; mkdir "$root/DEBIAN"
cat > "$root/DEBIAN/control" <<C
Package: sentinelpatch-agent
Version: $version
Architecture: $arch
Maintainer: SentinelPatch <support@sentinelpatch.example>
Section: admin
Priority: optional
Depends: passwd, ca-certificates
Description: Read-only security agent
 Reads this computer's security state and reports it to your organisation.
 It cannot run commands from the server.
C
{ echo '#!/bin/sh'; echo '[ "$1" = configure ] || exit 0'; body install.sh; } > "$root/DEBIAN/postinst"
{ echo '#!/bin/sh'; echo '[ "$1" = remove ] || exit 0'; body remove.sh; } > "$root/DEBIAN/prerm"
{ echo '#!/bin/sh'; echo '[ "$1" = purge ] || exit 0'; body purge.sh; } > "$root/DEBIAN/postrm"
chmod 0755 "$root"/DEBIAN/{postinst,prerm,postrm}
dpkg-deb --root-owner-group -Zxz --build "$root" "$out/sentinelpatch-agent-linux-$arch.deb" >/dev/null
rarch=$([ "$arch" = arm64 ] && echo aarch64 || echo x86_64)
cat > "$work/a.spec" <<S
Name: sentinelpatch-agent
Version: $version
Release: 1
Summary: Read-only security agent
License: Proprietary
Requires: shadow-utils, ca-certificates
AutoReqProv: no
%define _build_id_links none
%define __strip /bin/true
%define _binary_payload w6.xzdio
%description
Reads this computer's security state and reports it to your organisation. It cannot run commands from the server.
%install
install -D -m 0755 $exe %{buildroot}/usr/bin/sentinelpatch-agent
install -D -m 0644 $here/sentinelpatch-agent.service %{buildroot}/usr/lib/systemd/system/sentinelpatch-agent.service
%files
/usr/bin/sentinelpatch-agent
/usr/lib/systemd/system/sentinelpatch-agent.service
%post
$(body install.sh)
%preun
[ "\$1" = 0 ] || exit 0
$(body remove.sh)
%postun
[ "\$1" = 0 ] || exit 0
$(body purge.sh)
S
rpmbuild -bb --quiet --target "$rarch-linux" --define "_topdir $work/rpm" --define "_rpmdir $work/out" "$work/a.spec"
cp "$work"/out/*/*.rpm "$out/sentinelpatch-agent-linux-$arch.rpm"
