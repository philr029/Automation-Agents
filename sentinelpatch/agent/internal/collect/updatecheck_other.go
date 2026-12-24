//go:build !windows

package collect

import "context"

// KeepUpdateCheck and ForgetUpdateCheck are only needed on Windows.
func KeepUpdateCheck(context.Context) {}
func ForgetUpdateCheck()              {}
