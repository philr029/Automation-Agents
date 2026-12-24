//go:build windows

// Package service connects the agent to the operating system's service manager.
package service

import (
	"context"
	"io"
	"log"
	"os"
	"os/signal"

	"golang.org/x/sys/windows/svc"
)

type handler struct{ loop func(context.Context) }

func (h handler) Execute(_ []string, req <-chan svc.ChangeRequest, status chan<- svc.Status) (bool, uint32) {
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { h.loop(ctx); close(done) }()
	run := svc.Status{State: svc.Running, Accepts: svc.AcceptStop | svc.AcceptShutdown}
	status <- run
	for {
		select {
		case c := <-req:
			switch c.Cmd {
			case svc.Interrogate:
				status <- run
			case svc.Stop, svc.Shutdown:
				status <- svc.Status{State: svc.StopPending}
				cancel() // Windows ends the process when this returns, so a slow update check cannot hold up a shutdown.
				return false, 0
			}
		case <-done:
			cancel()
			return false, 0
		}
	}
}

// Run keeps the loop going as the named service, or in the foreground when a person starts it. Without a log file, a service writes no log.
func Run(name, logFile string, loop func(context.Context)) error {
	if is, err := svc.IsWindowsService(); err != nil {
		return err
	} else if is {
		if logFile == "" {
			log.SetOutput(io.Discard)
			return svc.Run(name, handler{loop})
		}
		if i, err := os.Stat(logFile); err == nil && i.Size() > 1<<20 {
			_ = os.Remove(logFile)
		}
		if f, err := os.OpenFile(logFile, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600); err == nil {
			defer f.Close()
			log.SetOutput(f)
		}
		return svc.Run(name, handler{loop})
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	loop(ctx)
	return nil
}
