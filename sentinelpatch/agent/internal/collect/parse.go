package collect

import (
	"regexp"
	"strconv"
	"strings"

	"github.com/philr029/automation-agents/sentinelpatch/agent/internal/inventory"
)

// The parsers live apart from the system calls so they can be tested on any computer.

func keyValues(s, sep string) map[string]string {
	m := map[string]string{}
	for _, l := range strings.Split(s, "\n") {
		if k, v, ok := strings.Cut(l, sep); ok {
			m[strings.TrimSpace(k)] = strings.Trim(strings.TrimSpace(v), `"`)
		}
	}
	return m
}

// email matches a maintainer's address. It is personal and not needed, so it is never sent.
var email = regexp.MustCompile(`\s*<[^>]*>`)

// parseDpkg reads dpkg-query lines: status, name, version, maintainer, architecture separated by tabs.
func parseDpkg(s string) []inventory.Software {
	out := []inventory.Software{}
	for _, l := range strings.Split(s, "\n") {
		if f := strings.Split(l, "\t"); len(f) == 5 && strings.HasPrefix(f[0], "ii") {
			out = append(out, inventory.Software{Name: f[1], Version: f[2], Publisher: strings.TrimSpace(email.ReplaceAllString(f[3], "")), Arch: f[4], Source: "dpkg"})
		}
	}
	return out
}
func parseRpm(s string) []inventory.Software {
	out := []inventory.Software{}
	for _, l := range strings.Split(s, "\n") {
		if f := strings.Split(l, "\t"); len(f) == 4 && f[0] != "gpg-pubkey" {
			out = append(out, inventory.Software{Name: f[0], Version: f[1], Publisher: f[2], Arch: f[3], Source: "rpm"})
		}
	}
	return out
}

var aptLine = regexp.MustCompile(`^Inst (\S+) (?:\[([^\]]*)\] )?\((\S+) (.*?) \[([^\]]*)\]\)`)

// parseApt reads a simulated upgrade, which lists pending packages without changing anything.
func parseApt(s string) []inventory.Update {
	out := []inventory.Update{}
	for _, l := range strings.Split(s, "\n") {
		if m := aptLine.FindStringSubmatch(l); m != nil && m[2] != "" {
			sec := strings.Contains(strings.ToLower(m[4]), "security")
			out = append(out, inventory.Update{Key: "apt:" + m[1], Title: m[1] + " " + m[2] + " to " + m[3], Security: sec})
		}
	}
	return out
}

// parseDnf reads "dnf updateinfo list --security": advisory, severity, package.
func parseDnf(s string) []inventory.Update {
	out := []inventory.Update{}
	seen := map[string]bool{}
	for _, l := range strings.Split(s, "\n") {
		f := strings.Fields(l)
		if len(f) != 3 || !strings.Contains(f[1], "/Sec") && !strings.EqualFold(f[1], "security") || seen[f[2]] {
			continue
		}
		seen[f[2]] = true
		sev := strings.TrimSuffix(f[1], "/Sec.")
		if strings.EqualFold(sev, "security") {
			sev = ""
		}
		out = append(out, inventory.Update{Key: "dnf:" + f[2], Title: f[2] + " (" + f[0] + ")", Severity: sev, Security: true})
	}
	return out
}

// parseSoftwareUpdate reads macOS "softwareupdate --list" output.
func parseSoftwareUpdate(s string) []inventory.Update {
	out := []inventory.Update{}
	label := ""
	for _, l := range strings.Split(s, "\n") {
		t := strings.TrimSpace(l)
		if v, ok := strings.CutPrefix(t, "* Label: "); ok {
			label = v
		} else if strings.HasPrefix(t, "Title: ") && label != "" {
			title, _, _ := strings.Cut(strings.TrimPrefix(t, "Title: "), ", Size")
			low := strings.ToLower(title)
			out = append(out, inventory.Update{Key: "macos:" + label, Title: strings.Replace(title, ", Version:", "", 1), Security: strings.Contains(low, "security") || strings.Contains(low, "macos") || strings.Contains(low, "safari")})
			label = ""
		}
	}
	return out
}

// antivirusState decodes the product state that Windows Security Center reports. The second byte says whether protection is on, the last whether signatures are current.
func antivirusState(state uint32) (enabled, current bool) {
	return (state>>8)&0xF0 == 0x10, state&0xFF == 0
}

// registryDate turns the installer's YYYYMMDD into YYYY-MM-DD.
func registryDate(s string) string {
	if len(s) == 8 {
		if _, err := strconv.Atoi(s); err == nil && s[4:6] >= "01" && s[4:6] <= "12" && s[6:] >= "01" && s[6:] <= "31" {
			return s[:4] + "-" + s[4:6] + "-" + s[6:]
		}
	}
	return ""
}
