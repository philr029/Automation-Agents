//go:build darwin

package collect

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/philr029/automation-agents/sentinelpatch/agent/internal/inventory"
)

func machineID() (string, error) {
	s, err := run(context.Background(), "/usr/sbin/ioreg", "-rd1", "-c", "IOPlatformExpertDevice")
	if m := regexp.MustCompile(`"IOPlatformUUID" = "([^"]+)"`).FindStringSubmatch(s); m != nil {
		return m[1], nil
	}
	return "", errors.Join(errors.New("the hardware identifier was not found"), err)
}
func platform(ctx context.Context, i *inventory.Inventory) {
	v := keyValues(must(run(ctx, "/usr/bin/sw_vers")), ":")
	i.OS.Platform, i.OS.Name, i.OS.Version, i.OS.Build = "macos", "macOS "+v["ProductVersion"], v["BuildVersion"], v["ProductVersion"]
	sys := func(k string) string { return strings.TrimSpace(must(run(ctx, "/usr/sbin/sysctl", "-n", k))) }
	i.Hardware.Manufacturer, i.Hardware.Model, i.Hardware.CPU = "Apple", sys("hw.model"), sys("machdep.cpu.brand_string")
	mem, _ := strconv.ParseInt(sys("hw.memsize"), 10, 64)
	i.Hardware.MemoryMB = mem / 1048576
	if m := regexp.MustCompile(`"IOPlatformSerialNumber" = "([^"]+)"`).FindStringSubmatch(must(run(ctx, "/usr/sbin/ioreg", "-rd1", "-c", "IOPlatformExpertDevice"))); m != nil {
		i.Hardware.Serial = m[1]
	}
	if m := regexp.MustCompile(`sec = (\d+)`).FindStringSubmatch(sys("kern.boottime")); m != nil {
		n, _ := strconv.ParseInt(m[1], 10, 64)
		t := time.Unix(n, 0).UTC()
		i.LastRestartAt = &t
	}
	apps, err := run(ctx, "/usr/sbin/system_profiler", "-json", "SPApplicationsDataType")
	i.Note("Installed applications", err)
	var p struct {
		Apps []struct {
			Name     string   `json:"_name"`
			Version  string   `json:"version"`
			Path     string   `json:"path"`
			Obtained string   `json:"obtained_from"`
			Signed   []string `json:"signed_by"`
		} `json:"SPApplicationsDataType"`
	}
	i.Note("Installed applications", json.Unmarshal([]byte(apps), &p))
	for _, a := range p.Apps {
		// Apple's own apps are updated with macOS. Only paths outside the system folder are listed, and the path itself is not sent.
		if strings.HasPrefix(a.Path, "/System/") || a.Version == "" {
			continue
		}
		pub := ""
		if len(a.Signed) > 0 {
			pub = regexp.MustCompile(`^Developer ID Application: | \([A-Z0-9]+\)$`).ReplaceAllString(a.Signed[0], "")
		}
		i.Software = append(i.Software, inventory.Software{Name: a.Name, Version: a.Version, Publisher: pub, Source: "applications", Arch: runtime.GOARCH})
	}
	o, err := run(ctx, "/usr/sbin/softwareupdate", "--list")
	i.MissingUpdates, i.UpdateScan = parseSoftwareUpdate(o), inventory.Scan{OK: err == nil, Detail: "From Apple's software update service."}
	i.Note("Update check", err)
	fv, err := run(ctx, "/usr/bin/fdesetup", "status")
	if err == nil {
		i.Posture.DiskEncryption = inventory.OnOff(strings.Contains(fv, "FileVault is On"), "FileVault is on.", "FileVault is off.")
	}
	if fw, err := run(ctx, "/usr/libexec/ApplicationFirewall/socketfilterfw", "--getglobalstate"); err == nil {
		i.Posture.Firewall = inventory.OnOff(strings.Contains(fw, "enabled"), "The macOS firewall is on.", "The macOS firewall is off.")
	}
	if gk, err := run(ctx, "/usr/sbin/spctl", "--status"); err == nil {
		i.Posture.Antivirus = inventory.OnOff(strings.Contains(gk, "assessments enabled"), "Gatekeeper is on. macOS updates XProtect itself.", "Gatekeeper is off.")
	}
	i.Posture.SecureBoot = inventory.Unknown("macOS does not report this to unprivileged tools.")
}
func must(s string, _ error) string { return s }
