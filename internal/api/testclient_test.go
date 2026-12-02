package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"testing"

	"github.com/ElmurodbekM/reja/internal/auth"
	"github.com/ElmurodbekM/reja/internal/db"
	dbq "github.com/ElmurodbekM/reja/internal/db/sqlc"
)

const testPassword = "password123"

type client struct {
	t    *testing.T
	base string
	http *http.Client
}

// newServer starts a router over a fresh in-memory database.
func newServer(t *testing.T) *httptest.Server {
	t.Helper()
	d, err := db.OpenMemory()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { d.Close() })
	q := dbq.New(d)
	srv := httptest.NewServer(NewRouter(Deps{DB: d, Q: q, Auth: &auth.Service{Q: q}, LoginFailDelay: 0}))
	t.Cleanup(srv.Close)
	return srv
}

func clientFor(t *testing.T, srv *httptest.Server) *client {
	jar, _ := cookiejar.New(nil)
	return &client{t: t, base: srv.URL + "/api/v1", http: &http.Client{Jar: jar}}
}

// newAnonClient returns a client against a fresh server with no setup done.
func newAnonClient(t *testing.T) *client {
	t.Helper()
	return clientFor(t, newServer(t))
}

// newClient returns a client against a fresh server, set up and signed in.
func newClient(t *testing.T) *client {
	t.Helper()
	c := newAnonClient(t)
	if r := c.do("POST", "/auth/setup", map[string]string{"password": testPassword}); r.StatusCode != 204 {
		t.Fatalf("setup: status %d", r.StatusCode)
	}
	return c
}

// second returns another cookie-jar client against the same server (a second browser).
func (c *client) second() *client {
	jar, _ := cookiejar.New(nil)
	return &client{t: c.t, base: c.base, http: &http.Client{Jar: jar}}
}

// do sends a request; body (if non-nil) is JSON-encoded. The caller owns the response body,
// which is closed on test cleanup.
func (c *client) do(method, path string, body any) *http.Response {
	c.t.Helper()
	var rd bytes.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			c.t.Fatal(err)
		}
		rd = *bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, c.base+path, &rd)
	if err != nil {
		c.t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	return c.send(req)
}

func (c *client) send(req *http.Request) *http.Response {
	c.t.Helper()
	resp, err := c.http.Do(req)
	if err != nil {
		c.t.Fatal(err)
	}
	c.t.Cleanup(func() { resp.Body.Close() })
	return resp
}

func decode[T any](t *testing.T, resp *http.Response) T {
	t.Helper()
	var v T
	if err := json.NewDecoder(resp.Body).Decode(&v); err != nil {
		t.Fatalf("decode: %v", err)
	}
	return v
}

type errBody struct {
	Error struct{ Code, Message string }
}
