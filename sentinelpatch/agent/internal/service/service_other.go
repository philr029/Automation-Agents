//go:build !windows

// Package service connects the agent to the operating system's service manager.
package service

import (
	"context"
	"os"
	"os/signal"
	"syscall"
)

func Run(_, _ string, loop func(context.Context)) error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	loop(ctx)
	return nil
}
