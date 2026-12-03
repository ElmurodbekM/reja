package auth

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/ElmurodbekM/reja/internal/db"
	dbq "github.com/ElmurodbekM/reja/internal/db/sqlc"
)

func newService(t *testing.T) *Service {
	t.Helper()
	d, err := db.OpenMemory()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { d.Close() })
	return &Service{Q: dbq.New(d)}
}

func TestSessionExpiry(t *testing.T) {
	ctx := context.Background()
	s := newService(t)
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	s.Now = func() time.Time { return now }
	tok, err := s.NewSession(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if ok, _ := s.Valid(ctx, tok); !ok {
		t.Fatal("fresh session invalid")
	}
	now = now.Add(29 * 24 * time.Hour)
	if ok, _ := s.Valid(ctx, tok); !ok {
		t.Fatal("day 29 session invalid")
	}
	now = now.Add(2 * 24 * time.Hour)
	if ok, _ := s.Valid(ctx, tok); ok {
		t.Fatal("expired session valid")
	}
}

func TestPasswordLifecycle(t *testing.T) {
	ctx := context.Background()
	s := newService(t)
	if need, _ := s.NeedsSetup(ctx); !need {
		t.Fatal("expected needs setup")
	}
	if err := s.SetPassword(ctx, "short"); !errors.Is(err, ErrWeakPassword) {
		t.Fatalf("err = %v", err)
	}
	if err := s.SetPassword(ctx, "longenough"); err != nil {
		t.Fatal(err)
	}
	if ok, _ := s.Check(ctx, "longenough"); !ok {
		t.Fatal("right password rejected")
	}
	if ok, _ := s.Check(ctx, "nope-nope"); ok {
		t.Fatal("wrong password accepted")
	}
}

func TestDropSessionsKeep(t *testing.T) {
	ctx := context.Background()
	s := newService(t)
	a, _ := s.NewSession(ctx)
	b, _ := s.NewSession(ctx)
	if err := s.DropSessions(ctx, a); err != nil {
		t.Fatal(err)
	}
	if ok, _ := s.Valid(ctx, a); !ok {
		t.Fatal("kept session dropped")
	}
	if ok, _ := s.Valid(ctx, b); ok {
		t.Fatal("other session survived")
	}
	if err := s.DropSessions(ctx, ""); err != nil {
		t.Fatal(err)
	}
	if ok, _ := s.Valid(ctx, a); ok {
		t.Fatal("session survived full drop")
	}
}

func TestPasswordLengthLimits(t *testing.T) {
	ctx := context.Background()
	s := newService(t)
	if err := s.SetPassword(ctx, strings.Repeat("a", 73)); !errors.Is(err, ErrPasswordTooLong) {
		t.Fatalf("73 bytes: err = %v", err)
	}
	if err := s.SetPassword(ctx, strings.Repeat("a", 72)); err != nil {
		t.Fatalf("72 bytes: %v", err)
	}
	if ok, _ := s.Check(ctx, strings.Repeat("a", 72)); !ok {
		t.Fatal("72-byte password rejected")
	}
}

func TestPruneExpired(t *testing.T) {
	ctx := context.Background()
	s := newService(t)
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	s.Now = func() time.Time { return now }
	old, err := s.NewSession(ctx)
	if err != nil {
		t.Fatal(err)
	}
	now = now.Add(20 * 24 * time.Hour)
	fresh, err := s.NewSession(ctx)
	if err != nil {
		t.Fatal(err)
	}
	now = now.Add(11 * 24 * time.Hour) // old expired one day ago, fresh still valid
	if err := s.PruneExpired(ctx); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Q.GetSession(ctx, hashToken(old)); !errors.Is(err, sql.ErrNoRows) {
		t.Fatalf("expired session row must be deleted, err = %v", err)
	}
	if ok, _ := s.Valid(ctx, fresh); !ok {
		t.Fatal("unexpired session pruned")
	}
}
