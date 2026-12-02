package api

import (
	"net/http"
	"strings"
	"testing"
)

type authState struct {
	NeedsSetup    bool `json:"needsSetup"`
	Authenticated bool `json:"authenticated"`
}

func expectStatus(t *testing.T, resp *http.Response, want int) {
	t.Helper()
	if resp.StatusCode != want {
		t.Fatalf("status = %d, want %d", resp.StatusCode, want)
	}
}

func TestStateNeedsSetup(t *testing.T) {
	c := newAnonClient(t)
	got := decode[authState](t, c.do("GET", "/auth/state", nil))
	if got != (authState{NeedsSetup: true}) {
		t.Fatalf("state = %+v", got)
	}
}

func TestSetupThenAuthenticated(t *testing.T) {
	c := newAnonClient(t)
	expectStatus(t, c.do("POST", "/auth/setup", map[string]string{"password": testPassword}), 204)
	got := decode[authState](t, c.do("GET", "/auth/state", nil))
	if got != (authState{Authenticated: true}) {
		t.Fatalf("state = %+v", got)
	}
}

func TestSetupRejectedWhenPasswordExists(t *testing.T) {
	c := newClient(t)
	expectStatus(t, c.second().do("POST", "/auth/setup", map[string]string{"password": "another-pass"}), 409)
}

func TestSetupRejectsShortPassword(t *testing.T) {
	c := newAnonClient(t)
	resp := c.do("POST", "/auth/setup", map[string]string{"password": "1234567"})
	expectStatus(t, resp, 400)
	if e := decode[errBody](t, resp); e.Error.Code != "validation" {
		t.Fatalf("code = %q", e.Error.Code)
	}
}

func TestLoginWrongPassword(t *testing.T) {
	c := newClient(t)
	resp := c.second().do("POST", "/auth/login", map[string]string{"password": "wrong-password"})
	expectStatus(t, resp, 401)
	if e := decode[errBody](t, resp); e.Error.Code != "unauthorized" {
		t.Fatalf("code = %q", e.Error.Code)
	}
}

func TestLoginRight(t *testing.T) {
	c := newClient(t).second()
	resp := c.do("POST", "/auth/login", map[string]string{"password": testPassword})
	expectStatus(t, resp, 204)
	var found bool
	for _, ck := range resp.Cookies() {
		if ck.Name == "reja_session" {
			found = true
			if !ck.HttpOnly || ck.SameSite != http.SameSiteLaxMode || ck.Value == "" {
				t.Fatalf("bad cookie: %+v", ck)
			}
		}
	}
	if !found {
		t.Fatal("no reja_session cookie")
	}
	expectStatus(t, c.do("GET", "/projects", nil), 200)
}

func TestProtectedRequiresSession(t *testing.T) {
	c := newAnonClient(t)
	resp := c.do("GET", "/projects", nil)
	expectStatus(t, resp, 401)
	if e := decode[errBody](t, resp); e.Error.Code != "unauthorized" {
		t.Fatalf("code = %q", e.Error.Code)
	}
}

func TestMutationRequiresJSON(t *testing.T) {
	c := newClient(t)
	req, _ := http.NewRequest("POST", c.base+"/auth/logout", strings.NewReader("x"))
	req.Header.Set("Content-Type", "text/plain")
	resp := c.send(req)
	expectStatus(t, resp, 415)
	if e := decode[errBody](t, resp); e.Error.Code != "unsupported_media_type" {
		t.Fatalf("code = %q", e.Error.Code)
	}
}

func TestEmptyDeleteNeedsXRequestedWith(t *testing.T) {
	c := newClient(t)
	req, _ := http.NewRequest("DELETE", c.base+"/nothing", nil)
	expectStatus(t, c.send(req), 415)
	req, _ = http.NewRequest("DELETE", c.base+"/nothing", nil)
	req.Header.Set("X-Requested-With", "reja")
	expectStatus(t, c.send(req), 404) // passes the CSRF guard, then no such route
}

func TestLogoutClearsSession(t *testing.T) {
	c := newClient(t)
	expectStatus(t, c.do("POST", "/auth/logout", nil), 204)
	expectStatus(t, c.do("GET", "/projects", nil), 401)
}

func TestChangePasswordDropsOtherSessions(t *testing.T) {
	a := newClient(t)
	b := a.second()
	expectStatus(t, b.do("POST", "/auth/login", map[string]string{"password": testPassword}), 204)
	expectStatus(t, b.do("GET", "/projects", nil), 200)

	expectStatus(t, a.do("POST", "/auth/password", map[string]string{"current": "bad-current", "new": "newpassword1"}), 400)
	expectStatus(t, a.do("POST", "/auth/password", map[string]string{"current": testPassword, "new": "newpassword1"}), 204)

	expectStatus(t, b.do("GET", "/projects", nil), 401)
	expectStatus(t, a.do("GET", "/projects", nil), 200)
	expectStatus(t, b.do("POST", "/auth/login", map[string]string{"password": "newpassword1"}), 204)
}

func TestSetupPasswordLengthLimit(t *testing.T) {
	c := newAnonClient(t)
	resp := c.do("POST", "/auth/setup", map[string]string{"password": strings.Repeat("a", 73)})
	expectStatus(t, resp, 400)
	if e := decode[errBody](t, resp); e.Error.Code != "validation" {
		t.Fatalf("code = %q", e.Error.Code)
	}
	expectStatus(t, c.do("POST", "/auth/setup", map[string]string{"password": strings.Repeat("a", 72)}), 204)
}

func TestSessionCookieSecureFlag(t *testing.T) {
	srv := newServer(t)
	login := func(c *client, https bool) *http.Cookie {
		req, _ := http.NewRequest("POST", c.base+"/auth/setup", strings.NewReader(`{"password":"password123"}`))
		req.Header.Set("Content-Type", "application/json")
		if https {
			req.Header.Set("X-Forwarded-Proto", "https")
		}
		for _, ck := range c.send(req).Cookies() {
			if ck.Name == "reja_session" {
				return ck
			}
		}
		t.Fatal("no session cookie")
		return nil
	}
	if !login(clientFor(t, srv), true).Secure {
		t.Fatal("cookie not Secure behind https proxy")
	}
	srv2 := newServer(t)
	if login(clientFor(t, srv2), false).Secure {
		t.Fatal("cookie Secure over plain http")
	}
}
