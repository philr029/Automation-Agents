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

// Prepare is run by the installer. ProgramData lets anyone create folders, so a folder that an ordinary person made
// first is replaced before the service can trust anything in it.
func Prepare(dir string) error {
	if i, err := os.Lstat(dir); err == nil {
		sd, err := windows.GetNamedSecurityInfo(dir, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION)
		if err != nil {
			return err
		}
		owner, _, err := sd.Owner()
		if err != nil {
			return err
		}
		trusted := owner.IsWellKnown(windows.WinBuiltinAdministratorsSid) || owner.IsWellKnown(windows.WinLocalSystemSid)
		if !trusted || !i.IsDir() || i.Mode()&(os.ModeSymlink|os.ModeIrregular) != 0 {
			if err = os.RemoveAll(dir); err != nil { // removes a link itself, never what it points to
				return err
			}
		}
	}
	return secureDir(dir)
}

// secureDir limits the folder to administrators, the system and the LocalService account the agent runs as.
func secureDir(dir string) error {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	admins, err := windows.CreateWellKnownSid(windows.WinBuiltinAdministratorsSid)
	if err != nil {
		return err
	}
	if is, err := windows.Token(0).IsMember(admins); err != nil || !is {
		return err // the service account can use the folder but may not change who else can
	}
	sd, err := windows.SecurityDescriptorFromString("O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1301bf;;;LS)")
	if err != nil {
		return err
	}
	acl, _, err := sd.DACL()
	if err != nil {
		return err
	}
	owner, _, err := sd.Owner()
	if err != nil {
		return err
	}
	return windows.SetNamedSecurityInfo(dir, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION|windows.PROTECTED_DACL_SECURITY_INFORMATION, owner, nil, acl, nil)
}
func keepOwner(string, string) error { return nil }

// removeDir leaves nothing behind. The folder holds only the identity and the service's own log.
func removeDir(dir string) {
	_ = os.Remove(filepath.Join(dir, LogName))
	_ = os.Remove(dir)
}
