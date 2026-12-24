// Package collect reads the state of this computer. It never changes anything, never reads documents,
// browsing data or credentials, and never contacts other computers on the network.
package collect

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"time"

	"github.com/philr029/automation-agents/sentinelpatch/agent/internal/inventory"
)

// Collect builds one inventory. A part that fails is noted and the rest still completes.
func Collect(ctx context.Context, version string) *inventory.Inventory {
	i := &inventory.Inventory{Schema: 1, CollectedAt: time.Now().UTC().Truncate(time.Second), AgentVersion: version, Notes: []string{}, Software: []inventory.Software{}, InstalledUpdates: []inventory.Update{}, MissingUpdates: []inventory.Update{}}
	i.Hostname, _ = os.Hostname()
	i.OS.Arch = runtime.GOARCH
	u := inventory.Unknown("The agent could not read this.")
	i.Posture = inventory.Posture{DiskEncryption: u, Firewall: u, Antivirus: u, SecureBoot: u}
	platform(ctx, i)
	return i
}

// MachineHash identifies the computer for re-enrolment without sending the raw machine identifier.
func MachineHash() (string, error) {
	id, err := machineID()
	if err != nil {
		return "", err
	}
	s := sha256.Sum256([]byte("sentinelpatch-machine-v1:" + strings.TrimSpace(id)))
	return hex.EncodeToString(s[:]), nil
}

// run starts one of the fixed system tools named in this package. Commands and arguments are constants in the source code:
// nothing received from the server is ever executed.
func run(ctx context.Context, name string, args ...string) (string, error) {
	c, cancel := context.WithTimeout(ctx, 4*time.Minute)
	defer cancel()
	cmd := exec.CommandContext(c, name, args...)
	cmd.Env = append(os.Environ(), "LC_ALL=C", "LANG=C")
	out, err := cmd.Output()
	return string(out), err
}
func has(name string) bool { _, err := exec.LookPath(name); return err == nil }
