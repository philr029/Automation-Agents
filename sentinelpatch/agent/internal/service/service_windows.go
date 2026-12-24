//go:build windows

// Package service connects the agent to the operating system's service manager.
package service

import (
	"context"
	"os"
	"os/signal"

	"golang.org/x/sys/windows/svc"
)

const Name = "SentinelPatchAgent"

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
func Run(loop func(context.Context)) error {
	if is, err := svc.IsWindowsService(); err != nil {
		return err
	} else if is {
		return svc.Run(Name, handler{loop})
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	loop(ctx)
	return nil
}
