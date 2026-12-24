// The SentinelPatch endpoint agent. It reads this computer's security state and reports it. It has no feature for running commands sent by anyone.
package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"math/rand/v2"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/philr029/automation-agents/sentinelpatch/agent/internal/client"
	"github.com/philr029/automation-agents/sentinelpatch/agent/internal/collect"
	"github.com/philr029/automation-agents/sentinelpatch/agent/internal/release"
	"github.com/philr029/automation-agents/sentinelpatch/agent/internal/service"
	"github.com/philr029/automation-agents/sentinelpatch/agent/internal/state"
)

var Version = "0.0.0-dev"

const help = `SentinelPatch agent %s

Reads this computer's security state and reports it to your organisation.
It cannot run commands from the server, read your files or see passwords.

  sentinelpatch-agent collect                  Show exactly what would be sent. Sends nothing.
  sentinelpatch-agent enrol --server ADDRESS   Join your organisation. Asks for the enrolment code.
  sentinelpatch-agent status                   Show the enrolment and last check-in.
  sentinelpatch-agent report                   Check now and send the result once.
  sentinelpatch-agent run                      Keep running and report on schedule (used by the service).
  sentinelpatch-agent rotate                   Replace the device certificate now.
  sentinelpatch-agent update [--check]         Install a newer signed release, or only look for one.
  sentinelpatch-agent unenrol                  Leave the organisation and delete this device's identity.
  sentinelpatch-agent version

`

func main() {
	log.SetFlags(log.LstdFlags | log.LUTC)
	cmd := "help"
	if len(os.Args) > 1 {
		cmd = os.Args[1]
	}
	fs := flag.NewFlagSet(cmd, flag.ExitOnError)
	dir := fs.String("data", state.DefaultDir(), "folder that holds this device's identity")
	server := fs.String("server", "", "address of your SentinelPatch server")
	codeFile := fs.String("code-file", "", "read the enrolment code from this file instead of asking")
	check := fs.Bool("check", false, "only look for an update")
	if len(os.Args) > 2 {
		_ = fs.Parse(os.Args[2:])
	}
	if err := command(cmd, *dir, *server, *codeFile, *check); err != nil {
		fmt.Fprintln(os.Stderr, "Error:", err)
		os.Exit(1)
	}
}
func command(cmd, dir, server, codeFile string, check bool) error {
	ctx := context.Background()
	switch cmd {
	case "collect":
		e := json.NewEncoder(os.Stdout)
		e.SetIndent("", "  ")
		return e.Encode(collect.Collect(ctx, Version))
	case "enrol", "enroll":
		if _, err := client.CheckServer(server); err != nil {
			return err
		}
		if _, err := state.Load(dir); err == nil {
			return errors.New("this computer is already enrolled. Run unenrol first")
		}
		code, err := readCode(codeFile)
		if err != nil {
			return err
		}
		host, _ := os.Hostname()
		s, err := client.Enrol(ctx, server, code, host, Version)
		if err != nil {
			return err
		}
		if err = s.Save(dir); err != nil {
			return fmt.Errorf("the identity could not be saved. Run this as an administrator: %w", err)
		}
		fmt.Println("Enrolled. Device", s.DeviceID)
		return nil
	case "status":
		s, err := state.Load(dir)
		if err != nil {
			return err
		}
		last := "never"
		if !s.LastCheckIn.IsZero() {
			last = s.LastCheckIn.Format(time.RFC3339)
		}
		fmt.Printf("Server:              %s\nDevice:              %s\nCertificate expires: %s\nLast check-in:       %s\nAgent version:       %s\n", s.Server, s.DeviceID, s.NotAfter.Format(time.DateOnly), last, Version)
		return nil
	case "report":
		return report(ctx, dir)
	case "run":
		return service.Run("SentinelPatchAgent", filepath.Join(dir, state.LogName), func(c context.Context) { loop(c, dir) })
	case "check-updates": // the separate Windows service that may ask Windows Update. It takes no input and makes no network connections of its own.
		return service.Run("SentinelPatchUpdateCheck", "", collect.KeepUpdateCheck)
	case "prepare": // used by the Windows installer
		return state.Prepare(dir)
	case "rotate":
		s, err := state.Load(dir)
		if err != nil {
			return err
		}
		if _, err = client.Rotate(ctx, s, true); err != nil {
			return err
		}
		fmt.Println("New certificate", s.Serial)
		return s.Save(dir)
	case "update":
		return update(ctx, dir, check)
	case "unenrol", "unenroll", "uninstall": // uninstall is used by the Windows installer
		if cmd == "uninstall" {
			collect.ForgetUpdateCheck()
		}
		if exe, err := os.Executable(); err == nil {
			_ = os.Remove(exe + ".old") // the copy kept by the last update
		}
		s, err := state.Load(dir)
		if errors.Is(err, state.ErrNotEnrolled) {
			fmt.Println("This computer is not enrolled.")
			return nil
		}
		if err == nil {
			if err = client.Unenrol(ctx, s); err != nil {
				fmt.Println("The server could not be told, so remove the device in the dashboard too:", err)
			}
		}
		if err = state.Remove(dir); err == nil {
			fmt.Println("This device's identity has been deleted.")
		}
		return err
	case "version", "--version":
		fmt.Println(Version)
		return nil
	case "help", "-h", "--help":
		fmt.Printf(help, Version)
		return nil
	}
	return fmt.Errorf("unknown command %q. Run sentinelpatch-agent help", cmd)
}

// readCode never takes the code as an argument, because other people on the computer can see command lines.
func readCode(file string) (string, error) {
	if file != "" {
		b, err := os.ReadFile(file)
		return strings.TrimSpace(strings.TrimPrefix(string(b), "\ufeff")), err
	}
	fmt.Fprint(os.Stderr, "Enrolment code: ")
	s, err := bufio.NewReader(os.Stdin).ReadString('\n')
	if s = strings.TrimSpace(s); s != "" {
		return s, nil
	}
	return "", errors.Join(errors.New("no enrolment code was given"), err)
}
func report(ctx context.Context, dir string) error {
	s, err := state.Load(dir)
	if err != nil {
		return err
	}
	if done, err := client.Rotate(ctx, s, false); err != nil {
		log.Println("certificate renewal will be tried again:", err)
	} else if done {
		log.Println("certificate renewed")
		if err = s.Save(dir); err != nil {
			return err
		}
	}
	i := collect.Collect(ctx, Version)
	if err = client.Submit(ctx, s, i); err != nil {
		return err
	}
	log.Printf("reported %d applications and %d missing updates", len(i.Software), len(i.MissingUpdates))
	return s.Save(dir)
}
func loop(ctx context.Context, dir string) {
	log.Println("agent", Version, "started")
	fails := 0
	for {
		wait := time.Minute // until someone enrols this computer
		if s, err := state.Load(dir); err == nil {
			if err = report(ctx, dir); err != nil {
				log.Println("report failed:", err)
				fails++
				wait = min(time.Duration(5<<min(fails, 6))*time.Minute, 6*time.Hour)
				var r *client.Refused
				if errors.As(err, &r) && r.Status == 403 {
					wait = 24 * time.Hour
				}
			} else {
				fails = 0
				wait = time.Duration(max(s.IntervalMinutes, 15)) * time.Minute
			}
			wait += time.Duration(rand.Int64N(int64(wait/10) + 1)) // spreads out large fleets
		} else if !errors.Is(err, state.ErrNotEnrolled) {
			log.Println(err)
		}
		select {
		case <-ctx.Done():
			log.Println("agent stopped")
			return
		case <-time.After(wait):
		}
	}
}

// update is run by an administrator or a deployment tool. The background service cannot replace its own program file, on purpose.
func update(ctx context.Context, dir string, only bool) error {
	s, err := state.Load(dir)
	if err != nil {
		return err
	}
	b, err := client.Get(ctx, s.Server+"/api/agent/v1/release", 1<<20)
	if err != nil {
		return err
	}
	var r struct{ Manifest, Signature string }
	if err = json.Unmarshal(b, &r); err != nil {
		return err
	}
	m, err := release.Verify(release.PublicKey, []byte(r.Manifest), r.Signature)
	if err != nil {
		return err
	}
	if !release.Newer(m.Version, Version) {
		fmt.Println("This is the latest version:", Version)
		return nil
	}
	fmt.Println("Version", m.Version, "is available. This computer has", Version)
	if only {
		return nil
	}
	f := m.Find(runtime.GOOS, runtime.GOARCH, "binary")
	if f == nil {
		return errors.New("the release has no program for this kind of computer")
	}
	if b, err = client.Get(ctx, s.Server+"/downloads/"+f.Name, f.Size); err != nil {
		return err
	}
	if err = f.Check(b); err != nil {
		return err
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	if exe, err = filepath.EvalSymlinks(exe); err != nil {
		return err
	}
	return swap(exe, b, m.Version)
}

// swap keeps the previous program next to the new one, so a bad release can be undone by renaming it back.
func swap(exe string, b []byte, version string) error {
	next, old := exe+".new", exe+".old"
	if err := os.WriteFile(next, b, 0o755); err != nil {
		return fmt.Errorf("run this as an administrator: %w", err)
	}
	_ = os.Remove(old)
	if err := os.Rename(exe, old); err != nil {
		os.Remove(next)
		return err
	}
	if err := os.Rename(next, exe); err != nil {
		_ = os.Rename(old, exe)
		return err
	}
	fmt.Println("Updated to", version+". Restart the SentinelPatch service to use it.")
	return nil
}
