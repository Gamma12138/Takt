package main

import (
	"cmp"
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"takt/server"
)

func main() {
	healthcheck := flag.Bool("healthcheck", false, "run HTTP healthcheck against local server and exit")
	flag.Parse()

	addr := cmp.Or(os.Getenv("TAKT_ADDR"), ":8092")

	if *healthcheck {
		if err := runHealthcheck(addr); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}

	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))

	syncToken := os.Getenv("TAKT_SYNC_TOKEN")
	if len(syncToken) < 12 {
		logger.Error("TAKT_SYNC_TOKEN is required (minimum 12 characters); refusing to start unauthenticated")
		os.Exit(1)
	}

	dataDir := cmp.Or(os.Getenv("TAKT_DATA_DIR"), "./data")
	maxBackups := 5
	if raw := os.Getenv("TAKT_MAX_BACKUPS"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed >= 0 {
			maxBackups = parsed
		}
	}

	store, err := server.NewFileStore(dataDir, maxBackups)
	if err != nil {
		logger.Error("failed to initialize file store", "err", err)
		os.Exit(1)
	}

	webFS, err := server.WebFS()
	if err != nil {
		logger.Error("failed to mount embedded web assets", "err", err)
		os.Exit(1)
	}

	srv := &http.Server{
		Addr:              addr,
		Handler:           server.NewHandler(store, syncToken, webFS),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	errCh := make(chan error, 1)
	go func() {
		logger.Info("takt server listening", "addr", addr, "dataDir", dataDir, "maxBackups", maxBackups)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
		close(errCh)
	}()

	select {
	case err := <-errCh:
		if err != nil {
			logger.Error("server error", "err", err)
			os.Exit(1)
		}
	case <-ctx.Done():
		logger.Info("shutting down takt server")
		shutCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := srv.Shutdown(shutCtx); err != nil {
			logger.Error("shutdown error", "err", err)
			os.Exit(1)
		}
	}
}

func runHealthcheck(addr string) error {
	target := addr
	if len(target) > 0 && target[0] == ':' {
		target = "127.0.0.1" + target
	}
	client := &http.Client{Timeout: 3 * time.Second}
	resp, err := client.Get("http://" + target + "/api/health")
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("unexpected health status: %d", resp.StatusCode)
	}
	return nil
}
