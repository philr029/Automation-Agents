//go:build windows

package collect

import (
	"context"
	"encoding/json"
	"errors"
	"runtime"
	"time"

	"golang.org/x/sys/windows/registry"

	"github.com/philr029/automation-agents/sentinelpatch/agent/internal/inventory"
)

// Windows Update refuses every limited service account, so a second small service asks as the system.
// The two never talk to each other: it writes here, where ordinary accounts, the agent's included, can only read.
const checkKey, checkValue = `SOFTWARE\SentinelPatch`, "UpdateCheck"
const checkEvery, checkMaxAge = 4 * time.Hour, 48 * time.Hour

type updateCheck struct {
	CheckedAt time.Time          `json:"checkedAt"`
	Error     string             `json:"error,omitempty"`
	Updates   []inventory.Update `json:"updates"`
}

// KeepUpdateCheck is the whole of the second service.
func KeepUpdateCheck(ctx context.Context) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for {
		wait := checkEvery
		c := updateCheck{}
		var err error
		if c.Updates, err = searchUpdates(); err != nil {
			c.Error, wait = err.Error(), 15*time.Minute
		}
		c.CheckedAt = time.Now().UTC()
		if b, err := json.Marshal(c); err == nil {
			if k, _, err := registry.CreateKey(hklm, checkKey, registry.SET_VALUE|registry.WOW64_64KEY); err == nil {
				_ = k.SetStringValue(checkValue, string(b))
				k.Close()
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
	}
}

// ForgetUpdateCheck removes the saved answer when the agent is uninstalled.
func ForgetUpdateCheck() { _ = registry.DeleteKey(hklm, checkKey) }

// savedCheck waits a little for the first answer, because both services start together.
func savedCheck(ctx context.Context) ([]inventory.Update, string, error) {
	for start := time.Now(); ; {
		if k, err := open(hklm, checkKey); err == nil {
			s := text(k, checkValue)
			k.Close()
			return readCheck(s, time.Now())
		}
		if time.Since(start) > 3*time.Minute {
			return nil, "", errors.New("the SentinelPatch Update Check service has not saved an answer yet")
		}
		select {
		case <-ctx.Done():
			return nil, "", ctx.Err()
		case <-time.After(3 * time.Second):
		}
	}
}
func readCheck(s string, now time.Time) ([]inventory.Update, string, error) {
	var c updateCheck
	if err := json.Unmarshal([]byte(s), &c); err != nil {
		return nil, "", errors.New("the saved update check could not be read")
	}
	if c.Error != "" {
		return nil, "", errors.New(c.Error)
	}
	if now.Sub(c.CheckedAt) > checkMaxAge {
		return nil, "", errors.New("the last update check was on " + c.CheckedAt.Format(time.DateOnly) + ", which is too old to rely on")
	}
	return c.Updates, "From Windows Update, checked " + c.CheckedAt.Format("2 January 2006 at 15:04") + " UTC.", nil
}
