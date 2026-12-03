package api

import (
	"database/sql"
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	dbq "github.com/ElmurodbekM/reja/internal/db/sqlc"
	"github.com/go-chi/chi/v5"
)

const iconMsg = "icon must be a lucide icon name (a-z, 0-9, -; 1-32 chars)"

const (
	defaultIcon       = "folder"
	defaultColor      = "#8b5cf6"
	defaultSprintDays = 14
)

var (
	projectKeyRe = regexp.MustCompile(`^[A-Z]{2,5}$`)
	colorRe      = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
	// Project icons are lucide icon names in kebab-case (no emoji).
	iconRe = regexp.MustCompile(`^[a-z0-9-]{1,32}$`)
)

type projectJSON struct {
	ID               int64  `json:"id"`
	Key              string `json:"key"`
	Name             string `json:"name"`
	Icon             string `json:"icon"`
	Color            string `json:"color"`
	SprintLengthDays int64  `json:"sprintLengthDays"`
	Archived         bool   `json:"archived"`
	NextNumber       int64  `json:"nextNumber"`
	CreatedAt        string `json:"createdAt"`
}

func toProjectJSON(p dbq.Project) projectJSON {
	return projectJSON{p.ID, p.Key, p.Name, p.Icon, p.Color, p.SprintLengthDays, p.Archived != 0, p.NextNumber, p.CreatedAt}
}

// projectView is the API form of a project: the stored fields plus derived ones. The export
// format uses projectJSON alone, so derived values are never exported or imported.
type projectView struct {
	projectJSON
	OpenCount int64 `json:"openCount"` // tasks not done
}

// projectView builds the API form of p, counting its open tasks.
func (s *server) projectView(r *http.Request, p dbq.Project) (projectView, error) {
	n, err := s.Q.CountOpenTasks(r.Context(), p.ID)
	return projectView{toProjectJSON(p), n}, err
}

// writeProject answers status with the API form of p.
func (s *server) writeProject(w http.ResponseWriter, r *http.Request, status int, p dbq.Project) {
	v, err := s.projectView(r, p)
	if err != nil {
		serverError(w, r, err)
		return
	}
	writeJSON(w, status, v)
}

// pathID parses a positive integer URL parameter.
func pathID(r *http.Request, name string) (int64, bool) {
	id, err := strconv.ParseInt(chi.URLParam(r, name), 10, 64)
	return id, err == nil && id > 0
}

// loadProject resolves the {name} URL parameter to a project, writing 404/500 itself on failure.
func (s *server) loadProject(w http.ResponseWriter, r *http.Request, name string) (dbq.Project, bool) {
	id, ok := pathID(r, name)
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "project not found")
		return dbq.Project{}, false
	}
	p, err := s.Q.GetProject(r.Context(), id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "not_found", "project not found")
		return p, false
	}
	if err != nil {
		serverError(w, r, err)
		return p, false
	}
	return p, true
}

func validName(s string) (string, bool) {
	s = strings.TrimSpace(s)
	n := utf8.RuneCountInString(s)
	return s, n >= 1 && n <= 80
}

func validSprintDays(n int64) bool { return n >= 1 && n <= 365 }

func (s *server) listProjects(w http.ResponseWriter, r *http.Request) {
	var include int64
	if r.URL.Query().Get("archived") == "true" {
		include = 1
	}
	rows, err := s.Q.ListProjects(r.Context(), include)
	if err != nil {
		serverError(w, r, err)
		return
	}
	counts, err := s.Q.ListOpenCounts(r.Context())
	if err != nil {
		serverError(w, r, err)
		return
	}
	open := make(map[int64]int64, len(counts))
	for _, c := range counts {
		open[c.ProjectID] = c.OpenCount
	}
	out := make([]projectView, 0, len(rows))
	for _, p := range rows {
		out = append(out, projectView{toProjectJSON(p), open[p.ID]})
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *server) createProject(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Key              string  `json:"key"`
		Name             string  `json:"name"`
		Icon             *string `json:"icon"`
		Color            *string `json:"color"`
		SprintLengthDays *int64  `json:"sprintLengthDays"`
	}
	if err := readJSON(r, &b); err != nil {
		writeError(w, http.StatusBadRequest, "validation", err.Error())
		return
	}
	if !projectKeyRe.MatchString(b.Key) {
		writeError(w, http.StatusBadRequest, "validation", "key must be 2-5 uppercase letters")
		return
	}
	name, ok := validName(b.Name)
	if !ok {
		writeError(w, http.StatusBadRequest, "validation", "name must be 1-80 characters")
		return
	}
	icon, color, days := defaultIcon, defaultColor, int64(defaultSprintDays)
	if b.Icon != nil {
		icon = *b.Icon
	}
	if b.Color != nil {
		color = *b.Color
	}
	if b.SprintLengthDays != nil {
		days = *b.SprintLengthDays
	}
	if !iconRe.MatchString(icon) {
		writeError(w, http.StatusBadRequest, "validation", iconMsg)
		return
	}
	if !colorRe.MatchString(color) {
		writeError(w, http.StatusBadRequest, "validation", "color must look like #rrggbb")
		return
	}
	if !validSprintDays(days) {
		writeError(w, http.StatusBadRequest, "validation", "sprintLengthDays must be 1-365")
		return
	}
	p, err := s.Q.CreateProject(r.Context(), dbq.CreateProjectParams{
		Key: b.Key, Name: name, Icon: icon, Color: color, SprintLengthDays: days,
		CreatedAt: time.Now().UTC().Format(time.RFC3339),
	})
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE constraint failed") {
			writeError(w, http.StatusConflict, "conflict", "project key already exists")
			return
		}
		serverError(w, r, err)
		return
	}
	s.writeProject(w, r, http.StatusCreated, p)
}

func (s *server) patchProject(w http.ResponseWriter, r *http.Request) {
	p, ok := s.loadProject(w, r, "id")
	if !ok {
		return
	}
	var b struct {
		Key              *string `json:"key"`
		Name             *string `json:"name"`
		Icon             *string `json:"icon"`
		Color            *string `json:"color"`
		SprintLengthDays *int64  `json:"sprintLengthDays"`
		Archived         *bool   `json:"archived"`
	}
	if err := readJSON(r, &b); err != nil {
		writeError(w, http.StatusBadRequest, "validation", err.Error())
		return
	}
	if b.Key != nil {
		writeError(w, http.StatusBadRequest, "validation", "project key cannot be changed")
		return
	}
	arg := dbq.UpdateProjectParams{ID: p.ID, Name: p.Name, Icon: p.Icon, Color: p.Color, SprintLengthDays: p.SprintLengthDays, Archived: p.Archived}
	if b.Name != nil {
		name, ok := validName(*b.Name)
		if !ok {
			writeError(w, http.StatusBadRequest, "validation", "name must be 1-80 characters")
			return
		}
		arg.Name = name
	}
	if b.Icon != nil {
		if !iconRe.MatchString(*b.Icon) {
			writeError(w, http.StatusBadRequest, "validation", iconMsg)
			return
		}
		arg.Icon = *b.Icon
	}
	if b.Color != nil {
		if !colorRe.MatchString(*b.Color) {
			writeError(w, http.StatusBadRequest, "validation", "color must look like #rrggbb")
			return
		}
		arg.Color = *b.Color
	}
	if b.SprintLengthDays != nil {
		if !validSprintDays(*b.SprintLengthDays) {
			writeError(w, http.StatusBadRequest, "validation", "sprintLengthDays must be 1-365")
			return
		}
		arg.SprintLengthDays = *b.SprintLengthDays
	}
	if b.Archived != nil {
		arg.Archived = 0
		if *b.Archived {
			arg.Archived = 1
		}
	}
	updated, err := s.Q.UpdateProject(r.Context(), arg)
	if err != nil {
		serverError(w, r, err)
		return
	}
	s.writeProject(w, r, http.StatusOK, updated)
}
