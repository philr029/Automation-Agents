//go:build windows

package state

import (
	"os"
	"path/filepath"

	"golang.org/x/sys/windows"
)

func DefaultDir() string {
	p, err := windows.KnownFolderPath(windows.FOLDERID_ProgramData, 0)
	if err != nil {
		p = `C:\ProgramData`
	}
	return filepath.Join(p, "SentinelPatch")
}

// secureDir limits the folder to administrators, the system and the LocalService account the agent runs as.
func secureDir(dir string) error {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	if !windows.GetCurrentProcessToken().IsElevated() {
		return nil // the service account can use the folder but may not change who else can
	}
	sd, err := windows.SecurityDescriptorFromString("D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1301bf;;;LS)")
	if err != nil {
		return err
	}
	acl, _, err := sd.DACL()
	if err != nil {
		return err
	}
	return windows.SetNamedSecurityInfo(dir, windows.SE_FILE_OBJECT, windows.DACL_SECURITY_INFORMATION|windows.PROTECTED_DACL_SECURITY_INFORMATION, nil, nil, acl, nil)
}
func keepOwner(string, string) error { return nil }
