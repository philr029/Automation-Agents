// Package inventory defines everything the agent may send. If a field is not here, it is not collected.
package inventory

import "time"

type Control struct {
	State  string `json:"state"` // on, off, partial, unknown, unsupported
	Detail string `json:"detail"`
}
type OS struct {
	Platform string `json:"platform"`
	Name     string `json:"name"`
	Version  string `json:"version"`
	Build    string `json:"build"`
	Arch     string `json:"arch"`
	Server   bool   `json:"server"`
}
type Hardware struct {
	Manufacturer string `json:"manufacturer"`
	Model        string `json:"model"`
	Serial       string `json:"serial"`
	CPU          string `json:"cpu"`
	MemoryMB     int64  `json:"memoryMb"`
	DiskGB       int64  `json:"diskGb"`
}
type Software struct {
	Name        string `json:"name"`
	Version     string `json:"version"`
	Publisher   string `json:"publisher"`
	Source      string `json:"source"`
	Arch        string `json:"arch"`
	InstalledOn string `json:"installedOn,omitempty"`
}
type Update struct {
	Key         string   `json:"key"`
	Title       string   `json:"title"`
	KB          string   `json:"kb,omitempty"`
	Severity    string   `json:"severity,omitempty"`
	Security    bool     `json:"security"`
	CVEs        []string `json:"cves,omitempty"`
	ReleasedOn  string   `json:"releasedOn,omitempty"`
	InstalledOn string   `json:"installedOn,omitempty"`
}
type Posture struct {
	DiskEncryption Control `json:"diskEncryption"`
	Firewall       Control `json:"firewall"`
	Antivirus      Control `json:"antivirus"`
	SecureBoot     Control `json:"secureBoot"`
}
type Scan struct {
	OK     bool   `json:"ok"`
	Detail string `json:"detail"`
}
type Inventory struct {
	Schema           int        `json:"schema"`
	CollectedAt      time.Time  `json:"collectedAt"`
	AgentVersion     string     `json:"agentVersion"`
	Hostname         string     `json:"hostname"`
	OS               OS         `json:"os"`
	Hardware         Hardware   `json:"hardware"`
	Posture          Posture    `json:"posture"`
	Software         []Software `json:"software"`
	InstalledUpdates []Update   `json:"installedUpdates"`
	MissingUpdates   []Update   `json:"missingUpdates"`
	UpdateScan       Scan       `json:"updateScan"`
	LastRestartAt    *time.Time `json:"lastRestartAt,omitempty"`
	PendingRestart   *bool      `json:"pendingRestart,omitempty"`
	Notes            []string   `json:"notes"`
}

// Note records something that could not be read, so the dashboard shows "unknown" instead of a guess.
func (i *Inventory) Note(what string, err error) {
	if err != nil && len(i.Notes) < 50 {
		m := what + ": " + err.Error()
		if len(m) > 290 {
			m = m[:290]
		}
		i.Notes = append(i.Notes, m)
	}
}
func Unknown(detail string) Control { return Control{State: "unknown", Detail: detail} }
func OnOff(on bool, yes, no string) Control {
	if on {
		return Control{State: "on", Detail: yes}
	}
	return Control{State: "off", Detail: no}
}
