// Package db opens the SQLite database and applies embedded migrations.
package db

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite" // registers the "sqlite" driver
)

const pragmas = "_pragma=foreign_keys(1)&_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)"

func openDSN(dsn string) (*sql.DB, error) {
	d, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	// Single connection: one writer, no SQLITE_BUSY, and in-memory DBs stay alive.
	d.SetMaxOpenConns(1)
	if err := d.Ping(); err != nil {
		d.Close()
		return nil, err
	}
	if err := Migrate(d); err != nil {
		d.Close()
		return nil, err
	}
	return d, nil
}

// Open opens <dataDir>/reja.db (creating dataDir if needed) and migrates it.
func Open(dataDir string) (*sql.DB, error) {
	if err := os.MkdirAll(dataDir, 0o755); err != nil {
		return nil, fmt.Errorf("create data dir: %w", err)
	}
	path := filepath.Join(dataDir, "reja.db")
	return openDSN("file:" + filepath.ToSlash(path) + "?" + pragmas)
}

// OpenMemory opens a private in-memory database for tests.
func OpenMemory() (*sql.DB, error) {
	b := make([]byte, 8)
	if _, err := rand.Read(b); err != nil {
		return nil, err
	}
	return openDSN("file:" + hex.EncodeToString(b) + "?mode=memory&cache=shared&" + pragmas)
}
