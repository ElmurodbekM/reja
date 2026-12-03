package api

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"time"

	dbq "github.com/ElmurodbekM/reja/internal/db/sqlc"
)

type sprintJSON struct {
	ID        int64   `json:"id"`
	ProjectID int64   `json:"projectId"`
	Number    int64   `json:"number"`
	Name      string  `json:"name"`
	Goal      string  `json:"goal"`
	StartDate *string `json:"startDate"`
	EndDate   *string `json:"endDate"`
	State     string  `json:"state"`
	TaskCount int64   `json:"taskCount"`
	DoneCount int64   `json:"doneCount"`
}

func nullStr(n sql.NullString) *string {
	if n.Valid {
		return &n.String
	}
	return nil
}

func toSprintJSON(r dbq.GetSprintWithCountsRow) sprintJSON {
	return sprintJSON{r.ID, r.ProjectID, r.Number, r.Name, r.Goal, nullStr(r.StartDate), nullStr(r.EndDate),
		r.State, r.TaskCount, r.DoneCount}
}

// conflictError is returned by helpers for state conflicts; handlers answer it with 409.
type conflictError string

func (e conflictError) Error() string { return string(e) }

// failSprint is fail plus 409 for conflictError.
func failSprint(w http.ResponseWriter, r *http.Request, err error) {
	var ce conflictError
	switch {
	case errors.As(err, &ce):
		writeError(w, http.StatusConflict, "conflict", ce.Error())
	default:
		fail(w, r, err)
	}
}

func parseDate(field, s string) (time.Time, error) {
	d, err := time.Parse(dateLayout, s)
	if err != nil || d.Format(dateLayout) != s {
		return time.Time{}, validationError(field + " must be YYYY-MM-DD")
	}
	return d, nil
}

func checkDateOrder(start, end sql.NullString) error {
	if start.Valid && end.Valid && end.String < start.String {
		return validationError("endDate must not be before startDate")
	}
	return nil
}

func (s *server) loadSprint(ctx context.Context, q *dbq.Queries, id int64) (sprintJSON, error) {
	r, err := q.GetSprintWithCounts(ctx, id)
	if err != nil {
		return sprintJSON{}, err
	}
	return toSprintJSON(r), nil
}

func (s *server) listSprints(w http.ResponseWriter, r *http.Request) {
	p, ok := s.loadProject(w, r, "id")
	if !ok {
		return
	}
	state := r.URL.Query().Get("state")
	switch state {
	case "", "planned", "active", "completed":
	default:
		fail(w, r, validationError("state must be planned, active or completed"))
		return
	}
	rows, err := s.Q.ListSprintsWithCounts(r.Context(), dbq.ListSprintsWithCountsParams{Pid: p.ID, State: state})
	if err != nil {
		fail(w, r, err)
		return
	}
	out := make([]sprintJSON, 0, len(rows))
	for _, x := range rows {
		out = append(out, toSprintJSON(dbq.GetSprintWithCountsRow(x)))
	}
	writeJSON(w, http.StatusOK, out)
}

// newPlannedSprint inserts the next numbered planned sprint of a project and returns its id.
func newPlannedSprint(ctx context.Context, q *dbq.Queries, projectID int64, name, goal string) (int64, error) {
	n, err := q.NextSprintNumber(ctx, projectID)
	if err != nil {
		return 0, err
	}
	return q.InsertSprint(ctx, dbq.InsertSprintParams{ProjectID: projectID, Number: n, Name: name, Goal: goal})
}

func (s *server) createSprint(w http.ResponseWriter, r *http.Request) {
	p, ok := s.loadProject(w, r, "id")
	if !ok {
		return
	}
	var b struct {
		Name *string `json:"name"`
		Goal *string `json:"goal"`
	}
	if err := readJSON(r, &b); err != nil {
		fail(w, r, validationError(err.Error()))
		return
	}
	var name, goal string
	if b.Name != nil {
		name = *b.Name
	}
	if b.Goal != nil {
		goal = *b.Goal
	}
	var out sprintJSON
	err := s.inTx(r.Context(), func(q *dbq.Queries) error {
		id, err := newPlannedSprint(r.Context(), q, p.ID, name, goal)
		if err != nil {
			return err
		}
		out, err = s.loadSprint(r.Context(), q, id)
		return err
	})
	if err != nil {
		fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (s *server) patchSprint(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "sprint not found")
		return
	}
	var b struct {
		Name      *string          `json:"name"`
		Goal      *string          `json:"goal"`
		StartDate Optional[string] `json:"startDate"`
		EndDate   Optional[string] `json:"endDate"`
	}
	if err := readJSON(r, &b); err != nil {
		fail(w, r, validationError(err.Error()))
		return
	}
	var out sprintJSON
	err := s.inTx(r.Context(), func(q *dbq.Queries) error {
		sp, err := q.GetSprintByID(r.Context(), id)
		if err != nil {
			return err
		}
		if b.Name != nil {
			sp.Name = *b.Name
		}
		if b.Goal != nil {
			sp.Goal = *b.Goal
		}
		for _, d := range []struct {
			field string
			in    Optional[string]
			dst   *sql.NullString
		}{{"startDate", b.StartDate, &sp.StartDate}, {"endDate", b.EndDate, &sp.EndDate}} {
			if !d.in.Set {
				continue
			}
			*d.dst = sql.NullString{}
			if !d.in.Null {
				if _, err := parseDate(d.field, d.in.Value); err != nil {
					return err
				}
				*d.dst = sql.NullString{String: d.in.Value, Valid: true}
			}
		}
		if err := checkDateOrder(sp.StartDate, sp.EndDate); err != nil {
			return err
		}
		if err := saveSprint(r.Context(), q, sp); err != nil {
			return err
		}
		out, err = s.loadSprint(r.Context(), q, id)
		return err
	})
	if err != nil {
		fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func saveSprint(ctx context.Context, q *dbq.Queries, sp dbq.Sprint) error {
	return q.UpdateSprint(ctx, dbq.UpdateSprintParams{
		Name: sp.Name, Goal: sp.Goal, StartDate: sp.StartDate, EndDate: sp.EndDate, State: sp.State, ID: sp.ID,
	})
}

func (s *server) deleteSprint(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "sprint not found")
		return
	}
	err := s.inTx(r.Context(), func(q *dbq.Queries) error {
		sp, err := q.GetSprintByID(r.Context(), id)
		if err != nil {
			return err
		}
		if sp.State != "planned" {
			return conflictError("only a planned sprint can be deleted")
		}
		if err := q.UnsetSprintTasks(r.Context(), sql.NullInt64{Int64: id, Valid: true}); err != nil {
			return err
		}
		return q.DeleteSprint(r.Context(), id)
	})
	if err != nil {
		failSprint(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *server) startSprint(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "sprint not found")
		return
	}
	var b struct {
		Today     string  `json:"today"`
		StartDate *string `json:"startDate"`
		EndDate   *string `json:"endDate"`
	}
	if err := readJSON(r, &b); err != nil {
		fail(w, r, validationError(err.Error()))
		return
	}
	today, err := parseDate("today", b.Today)
	if err != nil {
		fail(w, r, err)
		return
	}
	start := today
	if b.StartDate != nil {
		if start, err = parseDate("startDate", *b.StartDate); err != nil {
			fail(w, r, err)
			return
		}
	}
	var endSet bool
	var end time.Time
	if b.EndDate != nil {
		if end, err = parseDate("endDate", *b.EndDate); err != nil {
			fail(w, r, err)
			return
		}
		endSet = true
		if end.Before(start) {
			fail(w, r, validationError("endDate must not be before startDate"))
			return
		}
	}
	var out sprintJSON
	err = s.inTx(r.Context(), func(q *dbq.Queries) error {
		sp, err := q.GetSprintByID(r.Context(), id)
		if err != nil {
			return err
		}
		if sp.State != "planned" {
			return conflictError("only a planned sprint can be started")
		}
		active, err := q.HasActiveSprint(r.Context(), sp.ProjectID)
		if err != nil {
			return err
		}
		if active {
			return conflictError("another sprint is already active")
		}
		if !endSet {
			p, err := q.GetProject(r.Context(), sp.ProjectID)
			if err != nil {
				return err
			}
			end = start.AddDate(0, 0, int(p.SprintLengthDays)-1)
		}
		sp.State = "active"
		sp.StartDate = sql.NullString{String: start.Format(dateLayout), Valid: true}
		sp.EndDate = sql.NullString{String: end.Format(dateLayout), Valid: true}
		if err := checkDateOrder(sp.StartDate, sp.EndDate); err != nil {
			return err
		}
		if err := saveSprint(r.Context(), q, sp); err != nil {
			return err
		}
		out, err = s.loadSprint(r.Context(), q, id)
		return err
	})
	if err != nil {
		failSprint(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *server) completeSprint(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "sprint not found")
		return
	}
	var b struct {
		Today     string `json:"today"`
		CarryOver string `json:"carryOver"`
	}
	if err := readJSON(r, &b); err != nil {
		fail(w, r, validationError(err.Error()))
		return
	}
	if _, err := parseDate("today", b.Today); err != nil {
		fail(w, r, err)
		return
	}
	if b.CarryOver != "next" && b.CarryOver != "backlog" {
		fail(w, r, validationError("carryOver must be next or backlog"))
		return
	}
	var completed sprintJSON
	var next *sprintJSON
	err := s.inTx(r.Context(), func(q *dbq.Queries) error {
		sp, err := q.GetSprintByID(r.Context(), id)
		if err != nil {
			return err
		}
		if sp.State != "active" {
			return conflictError("only an active sprint can be completed")
		}
		target := sql.NullInt64{}
		if b.CarryOver == "next" {
			pl, err := q.FirstPlannedSprint(r.Context(), sp.ProjectID)
			switch {
			case err == nil:
				target = sql.NullInt64{Int64: pl.ID, Valid: true}
			case errors.Is(err, sql.ErrNoRows):
				nid, err := newPlannedSprint(r.Context(), q, sp.ProjectID, "", "")
				if err != nil {
					return err
				}
				target = sql.NullInt64{Int64: nid, Valid: true}
			default:
				return err
			}
		}
		err = q.MoveOpenTasks(r.Context(), dbq.MoveOpenTasksParams{
			ToSprint: target, UpdatedAt: time.Now().UTC().Format(time.RFC3339), FromSprint: sql.NullInt64{Int64: id, Valid: true},
		})
		if err != nil {
			return err
		}
		sp.State = "completed"
		if err := saveSprint(r.Context(), q, sp); err != nil {
			return err
		}
		if completed, err = s.loadSprint(r.Context(), q, id); err != nil {
			return err
		}
		if target.Valid {
			n, err := s.loadSprint(r.Context(), q, target.Int64)
			if err != nil {
				return err
			}
			next = &n
		}
		return nil
	})
	if err != nil {
		failSprint(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"completed": completed, "next": next})
}
