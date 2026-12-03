package api

import (
	"database/sql"
	"io/fs"
	"mime"
	"net/http"
	"time"

	"github.com/ElmurodbekM/reja/internal/auth"
	dbq "github.com/ElmurodbekM/reja/internal/db/sqlc"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
)

// Deps are the dependencies shared by all handlers.
type Deps struct {
	DB     *sql.DB
	Q      *dbq.Queries
	Auth   *auth.Service
	Static fs.FS // embedded SPA; nil disables SPA serving

	// LoginFailDelay is slept (serialized) after each wrong password to slow brute force.
	// Production sets 1s; tests leave it zero.
	LoginFailDelay time.Duration

	// Now is the clock; nil means time.Now. Tests inject a fixed one.
	Now func() time.Time
}

type server struct{ Deps }

// NewRouter builds the HTTP handler: /api/v1 plus the SPA fallback.
func NewRouter(d Deps) http.Handler {
	s := &server{d}
	r := chi.NewRouter()
	r.Use(securityHeaders, middleware.Recoverer)
	r.Get("/healthz", func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("ok")) })
	r.Route("/api/v1", func(r chi.Router) {
		r.Use(requireJSON)
		r.Get("/auth/state", s.authState)
		r.Post("/auth/setup", s.authSetup)
		r.Post("/auth/login", s.authLogin)
		r.Group(func(r chi.Router) {
			r.Use(s.requireSession)
			r.Post("/auth/logout", s.authLogout)
			r.Post("/auth/password", s.authPassword)
			r.Get("/projects", s.listProjects)
			r.Post("/projects", s.createProject)
			r.Patch("/projects/{id}", s.patchProject)
			r.Get("/labels", s.listLabels)
			r.Post("/labels", s.createLabel)
			r.Patch("/labels/{id}", s.patchLabel)
			r.Delete("/labels/{id}", s.deleteLabel)
			r.Get("/projects/{id}/tasks", s.listTasks)
			r.Post("/projects/{id}/tasks", s.createTask)
			r.Get("/tasks/{key}", s.getTask)
			r.Patch("/tasks/{id}", s.patchTask)
			r.Delete("/tasks/{id}", s.deleteTask)
			r.Post("/tasks/{id}/move", s.moveTask)
			r.Post("/tasks/{id}/subtasks", s.createSubtask)
			r.Patch("/subtasks/{id}", s.patchSubtask)
			r.Delete("/subtasks/{id}", s.deleteSubtask)
			r.Get("/projects/{id}/sprints", s.listSprints)
			r.Post("/projects/{id}/sprints", s.createSprint)
			r.Patch("/sprints/{id}", s.patchSprint)
			r.Delete("/sprints/{id}", s.deleteSprint)
			r.Post("/sprints/{id}/start", s.startSprint)
			r.Post("/sprints/{id}/complete", s.completeSprint)
			r.Get("/today", s.today)
			r.Get("/projects/{id}/board", s.board)
			r.Get("/search", s.search)
			r.Get("/export", s.exportData)
			r.Post("/import", s.importData)
		})
		r.NotFound(func(w http.ResponseWriter, _ *http.Request) {
			writeError(w, http.StatusNotFound, "not_found", "no such endpoint")
		})
	})
	if d.Static != nil {
		r.NotFound(spaHandler(d.Static).ServeHTTP)
	}
	return r
}

// securityHeaders forbids framing (clickjacking), MIME sniffing and cross-origin referrers.
func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Content-Security-Policy", "frame-ancestors 'none'")
		h.Set("Referrer-Policy", "same-origin")
		next.ServeHTTP(w, r)
	})
}

// requireJSON is the CSRF guard: mutations need Content-Type application/json, except an
// empty-body DELETE that carries X-Requested-With: reja.
func requireJSON(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodPost, http.MethodPatch, http.MethodPut, http.MethodDelete:
			mt, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
			emptyDelete := r.Method == http.MethodDelete && r.ContentLength == 0 && r.Header.Get("X-Requested-With") == "reja"
			if mt != "application/json" && !emptyDelete {
				writeError(w, http.StatusUnsupportedMediaType, "unsupported_media_type", "Content-Type must be application/json")
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

func (s *server) requireSession(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !s.authenticated(r) {
			writeError(w, http.StatusUnauthorized, "unauthorized", "sign in required")
			return
		}
		next.ServeHTTP(w, r)
	})
}
