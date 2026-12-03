package api

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func spaServer(t *testing.T) *httptest.Server {
	t.Helper()
	static := fstest.MapFS{
		"index.html":      {Data: []byte("<html>INDEX</html>")},
		"assets/app.js":   {Data: []byte("console.log(1)")},
		"favicon.svg":     {Data: []byte("<svg/>")},
		"assets/sub/x.js": {Data: []byte("x")},
	}
	srv := httptest.NewServer(NewRouter(Deps{Static: static}))
	t.Cleanup(srv.Close)
	return srv
}

func fetch(t *testing.T, method, url string) (*http.Response, string) {
	t.Helper()
	req, _ := http.NewRequest(method, url, nil)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	return res, string(b)
}

func TestSPAServesAsset(t *testing.T) {
	srv := spaServer(t)
	res, body := fetch(t, "GET", srv.URL+"/assets/app.js")
	if res.StatusCode != 200 || body != "console.log(1)" {
		t.Fatalf("got %d %q", res.StatusCode, body)
	}
	if cc := res.Header.Get("Cache-Control"); cc != "public, max-age=31536000, immutable" {
		t.Fatalf("cache-control %q", cc)
	}
	res, body = fetch(t, "GET", srv.URL+"/favicon.svg")
	if res.StatusCode != 200 || body != "<svg/>" || strings.Contains(res.Header.Get("Cache-Control"), "immutable") {
		t.Fatalf("favicon: %d %q %q", res.StatusCode, body, res.Header.Get("Cache-Control"))
	}
}

func TestSPAFallbackToIndex(t *testing.T) {
	srv := spaServer(t)
	for _, p := range []string{"/", "/p/ELM/board", "/assets/missing.js", "/assets", "/assets/sub", "/index.html"} {
		res, body := fetch(t, "GET", srv.URL+p)
		if res.StatusCode != 200 || body != "<html>INDEX</html>" {
			t.Errorf("%s: got %d %q", p, res.StatusCode, body)
		}
		if cc := res.Header.Get("Cache-Control"); cc != "no-cache" {
			t.Errorf("%s: cache-control %q", p, cc)
		}
	}
	res, body := fetch(t, "HEAD", srv.URL+"/p/ELM/board")
	if res.StatusCode != 200 || body != "" {
		t.Errorf("HEAD: %d %q", res.StatusCode, body)
	}
}

func TestSPANonGetIs405(t *testing.T) {
	srv := spaServer(t)
	res, _ := fetch(t, "POST", srv.URL+"/p/ELM/board")
	if res.StatusCode != 405 || res.Header.Get("Allow") != "GET, HEAD" {
		t.Fatalf("got %d allow=%q", res.StatusCode, res.Header.Get("Allow"))
	}
}

func TestSPAPathTraversal(t *testing.T) {
	srv := spaServer(t)
	for _, p := range []string{"/../go.mod", "/assets/../../go.mod", "/%2e%2e/go.mod", "/..%2fgo.mod"} {
		res, body := fetch(t, "GET", srv.URL+p)
		if res.StatusCode != 200 || body != "<html>INDEX</html>" {
			t.Errorf("%s: got %d %q", p, res.StatusCode, body)
		}
	}
}

func TestUnknownAPIReturnsJSON404(t *testing.T) {
	srv := spaServer(t)
	for _, m := range []string{"GET", "POST", "DELETE"} {
		for _, p := range []string{"/api/nope", "/api", "/api/v1/nope"} {
			res, body := fetch(t, m, srv.URL+p)
			// POST/DELETE without JSON content type under /api/v1 hit the CSRF guard first.
			if m != "GET" && p == "/api/v1/nope" {
				continue
			}
			if res.StatusCode != 404 || !strings.Contains(body, `"not_found"`) || !strings.HasPrefix(res.Header.Get("Content-Type"), "application/json") {
				t.Errorf("%s %s: got %d %q ct=%q", m, p, res.StatusCode, body, res.Header.Get("Content-Type"))
			}
		}
	}
}

func TestHealthzStillWorks(t *testing.T) {
	srv := spaServer(t)
	if res, body := fetch(t, "GET", srv.URL+"/healthz"); res.StatusCode != 200 || body != "ok" {
		t.Fatalf("got %d %q", res.StatusCode, body)
	}
}

func TestSecurityHeaders(t *testing.T) {
	spa, api := spaServer(t), newServer(t)
	for _, url := range []string{spa.URL + "/healthz", spa.URL + "/", api.URL + "/api/v1/auth/state"} {
		res, _ := fetch(t, "GET", url)
		path := strings.TrimPrefix(url, spa.URL)
		for h, want := range map[string]string{
			"X-Content-Type-Options":  "nosniff",
			"X-Frame-Options":         "DENY",
			"Content-Security-Policy": "frame-ancestors 'none'",
			"Referrer-Policy":         "same-origin",
		} {
			if got := res.Header.Get(h); got != want {
				t.Errorf("%s %s: got %q, want %q", path, h, got, want)
			}
		}
	}
}
