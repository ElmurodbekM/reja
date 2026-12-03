// Command reja is the Reja task tracker server.
package main

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/ElmurodbekM/reja/internal/api"
	"github.com/ElmurodbekM/reja/internal/auth"
	"github.com/ElmurodbekM/reja/internal/config"
	"github.com/ElmurodbekM/reja/internal/db"
	dbq "github.com/ElmurodbekM/reja/internal/db/sqlc"
	"github.com/ElmurodbekM/reja/web"
)

func main() {
	args := os.Args[1:]
	cmd := "serve"
	if len(args) > 0 && len(args[0]) > 0 && args[0][0] != '-' {
		cmd, args = args[0], args[1:]
	}
	switch cmd {
	case "serve":
		if err := serve(args); err != nil {
			log.Fatal(err)
		}
	case "reset-password":
		if err := resetPassword(args, os.Stdin, os.Stdout); err != nil {
			fmt.Fprintln(os.Stderr, "reset-password:", err)
			os.Exit(1)
		}
	default:
		fmt.Fprintf(os.Stderr, "unknown command %q\nusage: reja [serve|reset-password] [--port N] [--data DIR]\n", cmd)
		os.Exit(2)
	}
}

func serve(args []string) error {
	cfg, err := config.Load(args, os.Getenv)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(cfg.DataDir, 0o700); err != nil {
		return err
	}

	d, err := db.Open(cfg.DataDir)
	if err != nil {
		return err
	}
	defer d.Close()
	q := dbq.New(d)
	authSvc := &auth.Service{Q: q}
	if err := authSvc.PruneExpired(context.Background()); err != nil {
		log.Printf("prune expired sessions: %v", err)
	}
	static, err := fs.Sub(web.Dist, "dist")
	if err != nil {
		return err
	}
	handler := api.NewRouter(api.Deps{
		DB: d, Q: q, Auth: authSvc,
		Static: static, LoginFailDelay: time.Second,
	})

	// Generous read/write timeouts: an import may upload up to 50 MB over a slow link.
	srv := &http.Server{
		Addr:              fmt.Sprintf(":%d", cfg.Port),
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       120 * time.Second,
		WriteTimeout:      120 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	errc := make(chan error, 1)
	go func() { errc <- srv.ListenAndServe() }()
	log.Printf("reja listening on %s", srv.Addr)

	select {
	case err := <-errc:
		return err
	case <-ctx.Done():
	}
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}
