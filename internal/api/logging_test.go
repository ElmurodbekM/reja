package api

import (
	"bytes"
	"log"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/ElmurodbekM/reja/internal/auth"
	"github.com/ElmurodbekM/reja/internal/db"
	dbq "github.com/ElmurodbekM/reja/internal/db/sqlc"
	"github.com/go-chi/chi/v5/middleware"
)

// captureLog redirects the standard logger for the duration of the test.
func captureLog(t *testing.T) *bytes.Buffer {
	t.Helper()
	var buf bytes.Buffer
	prev, flags := log.Writer(), log.Flags()
	log.SetOutput(&buf)
	t.Cleanup(func() { log.SetOutput(prev); log.SetFlags(flags) })
	return &buf
}

func TestServerErrorIsLogged(t *testing.T) {
	d, err := db.OpenMemory()
	if err != nil {
		t.Fatal(err)
	}
	q := dbq.New(d)
	srv := httptest.NewServer(NewRouter(Deps{DB: d, Q: q, Auth: &auth.Service{Q: q}}))
	t.Cleanup(srv.Close)
	d.Close() // every query now fails
	buf := captureLog(t)
	res, body := fetch(t, "GET", srv.URL+"/api/v1/auth/state")
	if res.StatusCode != http.StatusInternalServerError || !strings.Contains(body, `"internal"`) {
		t.Fatalf("got %d %s", res.StatusCode, body)
	}
	if got := buf.String(); !strings.Contains(got, "GET /api/v1/auth/state: sql: database is closed") {
		t.Fatalf("log = %q", got)
	}
}

// quietEntry receives Recoverer's panic report instead of stderr, keeping test output clean.
type quietEntry struct{ panicked *bool }

func (quietEntry) Write(int, int, http.Header, time.Duration, any) {}
func (e quietEntry) Panic(any, []byte)                             { *e.panicked = true }

func TestPanicIsRecovered(t *testing.T) {
	router := NewRouter(Deps{}) // nil Auth: the auth state handler panics
	var panicked bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		router.ServeHTTP(w, middleware.WithLogEntry(r, quietEntry{&panicked}))
	}))
	t.Cleanup(srv.Close)
	res, _ := fetch(t, "GET", srv.URL+"/api/v1/auth/state")
	if res.StatusCode != http.StatusInternalServerError || !panicked {
		t.Fatalf("status %d, recovered %v", res.StatusCode, panicked)
	}
}
