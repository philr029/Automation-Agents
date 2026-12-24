//go:build !windows

package state

import (
	"os"
	"runtime"
	"syscall"
)

func DefaultDir() string {
	if runtime.GOOS == "darwin" {
		return "/Library/Application Support/SentinelPatch"
	}
	return "/var/lib/sentinelpatch"
}
func secureDir(dir string) error {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	return os.Chmod(dir, 0o700)
}

// keepOwner lets an administrator enrol the computer while the service account that owns the folder can still read the result.
func keepOwner(dir, f string) error {
	i, err := os.Stat(dir)
	if err != nil {
		return err
	}
	if s, ok := i.Sys().(*syscall.Stat_t); ok && os.Geteuid() == 0 {
		return os.Chown(f, int(s.Uid), int(s.Gid))
	}
	return nil
}
