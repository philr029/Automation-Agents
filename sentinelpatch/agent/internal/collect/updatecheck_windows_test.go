//go:build windows

package collect

import (
	"testing"
	"time"
)

func TestSavedCheckIsNeverAPassWhenOldOrFailed(t *testing.T) {
	now := time.Date(2026, 12, 24, 12, 0, 0, 0, time.UTC)
	if u, _, err := readCheck(`{"checkedAt":"2026-12-24T09:00:00Z","updates":[{"key":"wua:1","title":"KB1"}]}`, now); err != nil || len(u) != 1 {
		t.Fatal("a recent answer was not used:", u, err)
	}
	for name, s := range map[string]string{"old": `{"checkedAt":"2026-12-20T09:00:00Z","updates":[]}`, "failed": `{"checkedAt":"2026-12-24T09:00:00Z","error":"Windows error 0x8024402C","updates":[]}`, "damaged": `{`, "empty": ``} {
		if _, _, err := readCheck(s, now); err == nil {
			t.Error(name, "answer was accepted")
		}
	}
}
