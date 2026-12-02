package api

import (
	"database/sql"
	"errors"
	"net/http"
	"strings"
	"unicode/utf8"

	dbq "github.com/ElmurodbekM/reja/internal/db/sqlc"
)

type labelJSON struct {
	ID    int64  `json:"id"`
	Name  string `json:"name"`
	Color string `json:"color"`
}

func toLabelJSON(l dbq.Label) labelJSON { return labelJSON{l.ID, l.Name, l.Color} }

func validLabelName(s string) (string, bool) {
	s = strings.TrimSpace(s)
	n := utf8.RuneCountInString(s)
	return s, n >= 1 && n <= 50
}

func isUnique(err error) bool {
	return err != nil && strings.Contains(err.Error(), "UNIQUE constraint failed")
}

func (s *server) listLabels(w http.ResponseWriter, r *http.Request) {
	rows, err := s.Q.ListLabels(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal", "database error")
		return
	}
	out := make([]labelJSON, 0, len(rows))
	for _, l := range rows {
		out = append(out, toLabelJSON(l))
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *server) createLabel(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Name  string  `json:"name"`
		Color *string `json:"color"`
	}
	if err := readJSON(r, &b); err != nil {
		writeError(w, http.StatusBadRequest, "validation", err.Error())
		return
	}
	name, ok := validLabelName(b.Name)
	if !ok {
		writeError(w, http.StatusBadRequest, "validation", "name must be 1-50 characters")
		return
	}
	color := defaultColor
	if b.Color != nil {
		color = *b.Color
	}
	if !colorRe.MatchString(color) {
		writeError(w, http.StatusBadRequest, "validation", "color must look like #rrggbb")
		return
	}
	l, err := s.Q.CreateLabel(r.Context(), dbq.CreateLabelParams{Name: name, Color: color})
	if isUnique(err) {
		writeError(w, http.StatusConflict, "conflict", "label name already exists")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal", "database error")
		return
	}
	writeJSON(w, http.StatusCreated, toLabelJSON(l))
}

func (s *server) patchLabel(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "label not found")
		return
	}
	l, err := s.Q.GetLabel(r.Context(), id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "not_found", "label not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal", "database error")
		return
	}
	var b struct {
		Name  *string `json:"name"`
		Color *string `json:"color"`
	}
	if err := readJSON(r, &b); err != nil {
		writeError(w, http.StatusBadRequest, "validation", err.Error())
		return
	}
	arg := dbq.UpdateLabelParams{ID: l.ID, Name: l.Name, Color: l.Color}
	if b.Name != nil {
		name, ok := validLabelName(*b.Name)
		if !ok {
			writeError(w, http.StatusBadRequest, "validation", "name must be 1-50 characters")
			return
		}
		arg.Name = name
	}
	if b.Color != nil {
		if !colorRe.MatchString(*b.Color) {
			writeError(w, http.StatusBadRequest, "validation", "color must look like #rrggbb")
			return
		}
		arg.Color = *b.Color
	}
	updated, err := s.Q.UpdateLabel(r.Context(), arg)
	if isUnique(err) {
		writeError(w, http.StatusConflict, "conflict", "label name already exists")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal", "database error")
		return
	}
	writeJSON(w, http.StatusOK, toLabelJSON(updated))
}

func (s *server) deleteLabel(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "label not found")
		return
	}
	if _, err := s.Q.GetLabel(r.Context(), id); errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "not_found", "label not found")
		return
	} else if err != nil {
		writeError(w, http.StatusInternalServerError, "internal", "database error")
		return
	}
	if err := s.Q.DeleteLabel(r.Context(), id); err != nil { // task_labels rows cascade
		writeError(w, http.StatusInternalServerError, "internal", "database error")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
