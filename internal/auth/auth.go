// Package auth implements the single-user password and session handling.
package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"time"

	dbq "github.com/ElmurodbekM/reja/internal/db/sqlc"
	"golang.org/x/crypto/bcrypt"
)

const (
	passwordKey   = "password_hash"
	minPassword   = 8
	maxPassword   = 72
	SessionTTL    = 30 * 24 * time.Hour
	sessionFormat = time.RFC3339
)

// ErrWeakPassword is returned when a password is shorter than 8 bytes.
var ErrWeakPassword = errors.New("password must be at least 8 characters")

// ErrPasswordTooLong is returned when a password exceeds bcrypt's 72-byte limit.
var ErrPasswordTooLong = errors.New("password must be at most 72 bytes")

// Service manages the password and sessions.
type Service struct {
	Q   *dbq.Queries
	Now func() time.Time // injectable clock; defaults to time.Now
}

func (s *Service) now() time.Time {
	if s.Now != nil {
		return s.Now()
	}
	return time.Now()
}

func hashToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

// NeedsSetup reports whether no password has been set yet.
func (s *Service) NeedsSetup(ctx context.Context) (bool, error) {
	_, err := s.Q.GetSetting(ctx, passwordKey)
	if errors.Is(err, sql.ErrNoRows) {
		return true, nil
	}
	return false, err
}

// SetPassword stores a bcrypt hash of pw.
func (s *Service) SetPassword(ctx context.Context, pw string) error {
	if len(pw) < minPassword {
		return ErrWeakPassword
	}
	if len(pw) > maxPassword {
		return ErrPasswordTooLong
	}
	h, err := bcrypt.GenerateFromPassword([]byte(pw), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	return s.Q.UpsertSetting(ctx, dbq.UpsertSettingParams{Key: passwordKey, Value: string(h)})
}

// Check reports whether pw matches the stored password.
func (s *Service) Check(ctx context.Context, pw string) (bool, error) {
	h, err := s.Q.GetSetting(ctx, passwordKey)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	err = bcrypt.CompareHashAndPassword([]byte(h), []byte(pw))
	if errors.Is(err, bcrypt.ErrMismatchedHashAndPassword) {
		return false, nil
	}
	return err == nil, err
}

// NewSession creates a session valid for 30 days and returns its token.
func (s *Service) NewSession(ctx context.Context) (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	token := base64.RawURLEncoding.EncodeToString(b)
	err := s.Q.CreateSession(ctx, dbq.CreateSessionParams{
		TokenHash: hashToken(token),
		ExpiresAt: s.now().UTC().Add(SessionTTL).Format(sessionFormat),
	})
	if err != nil {
		return "", err
	}
	return token, nil
}

// Valid reports whether token names an unexpired session.
func (s *Service) Valid(ctx context.Context, token string) (bool, error) {
	if token == "" {
		return false, nil
	}
	h := hashToken(token)
	sess, err := s.Q.GetSession(ctx, h)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	exp, err := time.Parse(sessionFormat, sess.ExpiresAt)
	if err != nil {
		return false, nil
	}
	if !s.now().Before(exp) {
		return false, nil
	}
	return subtle.ConstantTimeCompare([]byte(sess.TokenHash), []byte(h)) == 1, nil
}

// Logout deletes the session for token.
func (s *Service) Logout(ctx context.Context, token string) error {
	return s.Q.DeleteSession(ctx, hashToken(token))
}

// DropSessions deletes every session except the one for keep (all when keep is empty).
func (s *Service) DropSessions(ctx context.Context, keep string) error {
	if keep == "" {
		return s.Q.DeleteAllSessions(ctx)
	}
	return s.Q.DeleteSessionsExcept(ctx, hashToken(keep))
}

// PruneExpired deletes sessions whose expiry has passed. Expired sessions are already rejected
// by Valid; this only keeps the table from growing.
func (s *Service) PruneExpired(ctx context.Context) error {
	return s.Q.DeleteExpiredSessions(ctx, s.now().UTC().Format(sessionFormat))
}
