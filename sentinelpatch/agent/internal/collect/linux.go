//go:build linux

package collect

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/philr029/automation-agents/sentinelpatch/agent/internal/inventory"
)

func read(p string) string { b, _ := os.ReadFile(p); return strings.TrimSpace(string(b)) }
func machineID() (string, error) {
	if s := read("/etc/machine-id"); s != "" {
		return s, nil
	}
	return "", errors.New("/etc/machine-id is missing or empty")
}
func platform(ctx context.Context, i *inventory.Inventory) {
	rel := keyValues(read("/etc/os-release"), "=")
	i.OS.Platform, i.OS.Name, i.OS.Version, i.OS.Build = "linux", rel["PRETTY_NAME"], rel["VERSION_ID"], read("/proc/sys/kernel/osrelease")
	if i.OS.Name == "" {
		i.OS.Name = "Linux"
	}
	h := &i.Hardware
	h.Manufacturer, h.Model, h.Serial = read("/sys/class/dmi/id/sys_vendor"), read("/sys/class/dmi/id/product_name"), read("/sys/class/dmi/id/product_serial")
	h.CPU = keyValues(read("/proc/cpuinfo"), ":")["model name"]
	kb, _ := strconv.ParseInt(strings.TrimSuffix(keyValues(read("/proc/meminfo"), ":")["MemTotal"], " kB"), 10, 64)
	h.MemoryMB = kb / 1024
	var fs syscall.Statfs_t
	if syscall.Statfs("/", &fs) == nil {
		h.DiskGB = int64(fs.Blocks) * fs.Bsize / 1e9
	}
	if up, err := strconv.ParseFloat(strings.Split(read("/proc/uptime")+" ", " ")[0], 64); err == nil {
		t := time.Now().Add(-time.Duration(up) * time.Second).UTC().Truncate(time.Minute)
		i.LastRestartAt = &t
	}
	switch {
	case has("dpkg-query"):
		s, err := run(ctx, "dpkg-query", "-W", "-f=${db:Status-Abbrev}\t${Package}\t${Version}\t${Maintainer}\t${Architecture}\n")
		i.Note("Installed packages", err)
		i.Software = append(i.Software, parseDpkg(s)...)
		_, err = os.Stat("/var/run/reboot-required")
		p := err == nil
		i.PendingRestart = &p
		s, err = run(ctx, "apt-get", "-s", "-o", "Debug::NoLocking=true", "dist-upgrade")
		i.MissingUpdates, i.UpdateScan = parseApt(s), inventory.Scan{OK: err == nil, Detail: "Based on the package lists last downloaded by this computer."}
		if err == nil && len(aptLists()) == 0 {
			i.UpdateScan = inventory.Scan{Detail: "The package lists have never been downloaded on this computer."}
		}
		i.Note("Update check", err)
	case has("rpm"):
		s, err := run(ctx, "rpm", "-qa", "--qf", "%{NAME}\t%{VERSION}-%{RELEASE}\t%{VENDOR}\t%{ARCH}\n")
		i.Note("Installed packages", err)
		i.Software = append(i.Software, parseRpm(s)...)
		if has("dnf") {
			s, err = run(ctx, "dnf", "-q", "-C", "updateinfo", "list", "--security")
			i.MissingUpdates, i.UpdateScan = parseDnf(s), inventory.Scan{OK: err == nil, Detail: "Based on the update information last downloaded by this computer."}
			i.Note("Update check", err)
		}
	default:
		i.UpdateScan.Detail = "This distribution's package manager is not supported yet."
	}
	i.Posture = inventory.Posture{DiskEncryption: encryption(), Firewall: firewall(ctx), Antivirus: antivirus(ctx), SecureBoot: secureBoot()}
}
func aptLists() []string { m, _ := filepath.Glob("/var/lib/apt/lists/*Release"); return m }

// encryption looks for a LUKS layer beneath the root file system.
func encryption() inventory.Control {
	dev := ""
	for _, l := range strings.Split(read("/proc/self/mounts"), "\n") {
		if f := strings.Fields(l); len(f) > 1 && f[1] == "/" {
			dev = f[0]
		}
	}
	real, err := filepath.EvalSymlinks(dev)
	if err != nil || !strings.HasPrefix(real, "/dev/") {
		return inventory.Unknown("The root file system is not on a disk the agent can identify.")
	}
	var crypt func(string, int) bool
	crypt = func(n string, depth int) bool {
		if strings.HasPrefix(read("/sys/class/block/"+n+"/dm/uuid"), "CRYPT-") {
			return true
		}
		s, _ := filepath.Glob("/sys/class/block/" + n + "/slaves/*")
		for _, x := range s {
			if depth < 6 && crypt(filepath.Base(x), depth+1) {
				return true
			}
		}
		return false
	}
	return inventory.OnOff(crypt(filepath.Base(real), 0), "The system disk is encrypted with LUKS.", "The system disk is not encrypted.")
}
func firewall(ctx context.Context) inventory.Control {
	if c := read("/etc/ufw/ufw.conf"); c != "" && strings.Contains(c, "ENABLED=yes") {
		return inventory.Control{State: "on", Detail: "UFW is enabled."}
	}
	if has("systemctl") {
		for _, s := range []string{"firewalld", "nftables"} {
			if o, _ := run(ctx, "systemctl", "is-active", s); strings.TrimSpace(o) == "active" {
				return inventory.Control{State: "on", Detail: s + " is running."}
			}
		}
		if _, err := os.Stat("/run/systemd/system"); err == nil {
			return inventory.Control{State: "off", Detail: "UFW, firewalld and nftables are all inactive."}
		}
	}
	return inventory.Unknown("No supported firewall service was found.")
}
func antivirus(ctx context.Context) inventory.Control {
	if has("systemctl") {
		for s, n := range map[string]string{"mdatp": "Microsoft Defender for Endpoint", "clamav-daemon": "ClamAV", "clamd@scan": "ClamAV", "falcon-sensor": "CrowdStrike Falcon", "sentinelone": "SentinelOne"} {
			if o, _ := run(ctx, "systemctl", "is-active", s); strings.TrimSpace(o) == "active" {
				return inventory.Control{State: "on", Detail: n + " is running."}
			}
		}
	}
	return inventory.Unknown("No known protection service is running. Check by hand if another method is used.")
}
func secureBoot() inventory.Control {
	if _, err := os.Stat("/sys/firmware/efi"); err != nil {
		return inventory.Control{State: "unsupported", Detail: "This computer did not start in UEFI mode."}
	}
	m, _ := filepath.Glob("/sys/firmware/efi/efivars/SecureBoot-*")
	if len(m) == 0 {
		return inventory.Unknown("The firmware did not report Secure Boot.")
	}
	b, err := os.ReadFile(m[0])
	if err != nil || len(b) != 5 {
		return inventory.Unknown("The firmware setting could not be read.")
	}
	return inventory.OnOff(b[4] == 1, "Secure Boot is on.", "Secure Boot is off.")
}
