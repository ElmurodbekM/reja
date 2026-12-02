package api

import (
	"net/http"
	"sync"
	"time"

	"github.com/ElmurodbekM/reja/internal/auth"
)

const cookieName = "reja_session"

// authMu serializes password checks and setup, so failed-login delays throttle
// concurrent brute force and setup cannot race.
var authMu sync.Mutex

func (s *server) sessionToken(r *http.Request) string {
	if c, err := r.Cookie(cookieName); err == nil {
		return c.Value
	}
	return ""
}

func (s *server) authenticated(r *http.Request) bool {
	ok, err := s.Auth.Valid(r.Context(), s.sessionToken(r))
	return err == nil && ok
}

func isHTTPS(r *http.Request) bool {
	return r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https"
}

func setSessionCookie(w http.ResponseWriter, r *http.Request, token string, maxAge time.Duration) {
	http.SetCookie(w, &http.Cookie{
		Name:     cookieName,
		Value:    token,
		Path:     "/",
		MaxAge:   int(maxAge.Seconds()),
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   isHTTPS(r),
	})
}

func (s *server) startSession(w http.ResponseWriter, r *http.Request) bool {
	token, err := s.Auth.NewSession(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal", "could not create session")
		return false
	}
	setSessionCookie(w, r, token, auth.SessionTTL)
	return true
}

type passwordBody struct {
	Password string `json:"password"`
}

func (s *server) authState(w http.ResponseWriter, r *http.Request) {
	need, err := s.Auth.NeedsSetup(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal", "database error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"needsSetup": need, "authenticated": s.authenticated(r)})
}

func (s *server) authSetup(w http.ResponseWriter, r *http.Request) {
	var b passwordBody
	if err := readJSON(r, &b); err != nil {
		writeError(w, http.StatusBadRequest, "validation", err.Error())
		return
	}
	authMu.Lock()
	defer authMu.Unlock()
	need, err := s.Auth.NeedsSetup(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal", "database error")
		return
	}
	if !need {
		writeError(w, http.StatusConflict, "conflict", "password already set")
		return
	}
	if err := s.Auth.SetPassword(r.Context(), b.Password); err != nil {
		if err == auth.ErrWeakPassword {
			writeError(w, http.StatusBadRequest, "validation", err.Error())
		} else {
			writeError(w, http.StatusInternalServerError, "internal", "could not set password")
		}
		return
	}
	if s.startSession(w, r) {
		w.WriteHeader(http.StatusNoContent)
	}
}

// checkPassword verifies pw, sleeping (while holding authMu) on failure.
func (s *server) checkPassword(r *http.Request, pw string) (bool, error) {
	authMu.Lock()
	defer authMu.Unlock()
	ok, err := s.Auth.Check(r.Context(), pw)
	if err == nil && !ok {
		time.Sleep(s.LoginFailDelay)
	}
	return ok, err
}

func (s *server) authLogin(w http.ResponseWriter, r *http.Request) {
	var b passwordBody
	if err := readJSON(r, &b); err != nil {
		writeError(w, http.StatusBadRequest, "validation", err.Error())
		return
	}
	ok, err := s.checkPassword(r, b.Password)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal", "database error")
		return
	}
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "wrong password")
		return
	}
	if s.startSession(w, r) {
		w.WriteHeader(http.StatusNoContent)
	}
}

func (s *server) authLogout(w http.ResponseWriter, r *http.Request) {
	_ = s.Auth.Logout(r.Context(), s.sessionToken(r))
	setSessionCookie(w, r, "", -time.Second)
	w.WriteHeader(http.StatusNoContent)
}

func (s *server) authPassword(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Current string `json:"current"`
		New     string `json:"new"`
	}
	if err := readJSON(r, &b); err != nil {
		writeError(w, http.StatusBadRequest, "validation", err.Error())
		return
	}
	ok, err := s.checkPassword(r, b.Current)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal", "database error")
		return
	}
	if !ok {
		writeError(w, http.StatusBadRequest, "validation", "current password is incorrect")
		return
	}
	if err := s.Auth.SetPassword(r.Context(), b.New); err != nil {
		if err == auth.ErrWeakPassword {
			writeError(w, http.StatusBadRequest, "validation", err.Error())
		} else {
			writeError(w, http.StatusInternalServerError, "internal", "could not set password")
		}
		return
	}
	if err := s.Auth.DropSessions(r.Context(), s.sessionToken(r)); err != nil {
		writeError(w, http.StatusInternalServerError, "internal", "database error")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
