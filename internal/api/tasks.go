package api

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	dbq "github.com/ElmurodbekM/reja/internal/db/sqlc"
	"github.com/ElmurodbekM/reja/internal/rank"
	"github.com/go-chi/chi/v5"
)

const (
	maxTitleRunes = 500
	dateLayout    = "2006-01-02"
)

var validStatuses = map[string]bool{"backlog": true, "todo": true, "in_progress": true, "done": true}

// validationError is returned by helpers for input problems; handlers answer it with 400.
type validationError string

func (e validationError) Error() string { return string(e) }

// fail writes the response matching err: 400 for validationError, 404 for sql.ErrNoRows, else
// 500 (logged).
func fail(w http.ResponseWriter, r *http.Request, err error) {
	var ve validationError
	switch {
	case errors.As(err, &ve):
		writeError(w, http.StatusBadRequest, "validation", ve.Error())
	case errors.Is(err, sql.ErrNoRows):
		writeError(w, http.StatusNotFound, "not_found", "not found")
	default:
		serverError(w, r, err)
	}
}

type taskJSON struct {
	ID          int64   `json:"id"`
	ProjectID   int64   `json:"projectId"`
	Key         string  `json:"key"`
	Number      int64   `json:"number"`
	Title       string  `json:"title"`
	Description string  `json:"description"`
	Status      string  `json:"status"`
	Priority    int64   `json:"priority"`
	DueDate     *string `json:"dueDate"`
	SprintID    *int64  `json:"sprintId"`
	Rank        string  `json:"rank"`
	LabelIDs    []int64 `json:"labelIds"`
	CreatedAt   string  `json:"createdAt"`
	UpdatedAt   string  `json:"updatedAt"`
	ClosedAt    *string `json:"closedAt"`
}

type subtaskJSON struct {
	ID       int64  `json:"id"`
	TaskID   int64  `json:"taskId"`
	Title    string `json:"title"`
	Done     bool   `json:"done"`
	Position int64  `json:"position"`
}

type taskDetailJSON struct {
	taskJSON
	Subtasks []subtaskJSON `json:"subtasks"`
}

func toTaskJSON(t dbq.Task, key string, labelIDs []int64) taskJSON {
	if labelIDs == nil {
		labelIDs = []int64{}
	}
	j := taskJSON{
		ID: t.ID, ProjectID: t.ProjectID, Key: key + "-" + strconv.FormatInt(t.Number, 10), Number: t.Number,
		Title: t.Title, Description: t.Description, Status: t.Status, Priority: t.Priority,
		Rank: t.Rank, LabelIDs: labelIDs, CreatedAt: t.CreatedAt, UpdatedAt: t.UpdatedAt,
	}
	if t.DueDate.Valid {
		j.DueDate = &t.DueDate.String
	}
	if t.SprintID.Valid {
		j.SprintID = &t.SprintID.Int64
	}
	if t.ClosedAt.Valid {
		j.ClosedAt = &t.ClosedAt.String
	}
	return j
}

// loadTask returns the JSON form of task id (with its label ids). It returns sql.ErrNoRows when
// the task does not exist. Pass s.Q, or a transaction-bound *dbq.Queries when inside a
// transaction (the database has a single connection, so never mix the two).
func (s *server) loadTask(ctx context.Context, q *dbq.Queries, id int64) (taskJSON, error) {
	t, err := q.GetTask(ctx, id)
	if err != nil {
		return taskJSON{}, err
	}
	p, err := q.GetProject(ctx, t.ProjectID)
	if err != nil {
		return taskJSON{}, err
	}
	ids, err := q.ListTaskLabelIDs(ctx, t.ID)
	if err != nil {
		return taskJSON{}, err
	}
	return toTaskJSON(t, p.Key, ids), nil
}

// setSprint assigns task (in memory; the caller persists it) to sprintID, or to the backlog when
// sprintID is nil. A sprint must belong to the task's project and not be completed, otherwise a
// validationError is returned. Joining a sprint turns status backlog into todo; leaving to the
// backlog keeps the status. q may be transaction-bound.
func setSprint(ctx context.Context, q *dbq.Queries, task *dbq.Task, sprintID *int64) error {
	if sprintID == nil {
		task.SprintID = sql.NullInt64{}
		return nil
	}
	sp, err := q.GetSprintByID(ctx, *sprintID)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && sp.ProjectID != task.ProjectID) {
		return validationError("sprintId must be a sprint of the same project")
	}
	if err != nil {
		return err
	}
	if sp.State == "completed" {
		return validationError("cannot add tasks to a completed sprint")
	}
	task.SprintID = sql.NullInt64{Int64: sp.ID, Valid: true}
	if task.Status == "backlog" {
		task.Status = "todo"
	}
	return nil
}

// setStatus changes the status in memory and maintains closedAt. A task that leaves done while
// it sits in a completed sprint goes back to the backlog (sprint_id NULL): completed sprints hold
// only finished work and accept no open tasks. q may be transaction-bound.
func setStatus(ctx context.Context, q *dbq.Queries, task *dbq.Task, status, now string) error {
	if task.Status == status {
		return nil
	}
	wasDone := task.Status == "done"
	task.Status = status
	if status == "done" {
		task.ClosedAt = sql.NullString{String: now, Valid: true}
		return nil
	}
	task.ClosedAt = sql.NullString{}
	if !wasDone || !task.SprintID.Valid {
		return nil
	}
	sp, err := q.GetSprintByID(ctx, task.SprintID.Int64)
	if err != nil {
		return err
	}
	if sp.State == "completed" {
		task.SprintID = sql.NullInt64{}
	}
	return nil
}

func (s *server) inTx(ctx context.Context, fn func(q *dbq.Queries) error) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback() //nolint:errcheck // no-op after commit
	if err := fn(s.Q.WithTx(tx)); err != nil {
		return err
	}
	return tx.Commit()
}

func validTitle(t string) (string, error) {
	t = strings.TrimSpace(t)
	if n := utf8.RuneCountInString(t); n < 1 || n > maxTitleRunes {
		return "", validationError("title must be 1-500 characters")
	}
	return t, nil
}

func validPriority(p int64) error {
	if p < 0 || p > 4 {
		return validationError("priority must be 0-4")
	}
	return nil
}

func validStatus(st string) error {
	if !validStatuses[st] {
		return validationError("status must be backlog, todo, in_progress or done")
	}
	return nil
}

func parseDueDate(s string) (sql.NullString, error) {
	d, err := time.Parse(dateLayout, s)
	if err != nil || d.Format(dateLayout) != s {
		return sql.NullString{}, validationError("dueDate must be YYYY-MM-DD")
	}
	return sql.NullString{String: s, Valid: true}, nil
}

// replaceLabels sets the label set of a task to ids, rejecting unknown labels.
func replaceLabels(ctx context.Context, q *dbq.Queries, taskID int64, ids []int64) error {
	seen := map[int64]bool{}
	for _, id := range ids {
		if seen[id] {
			continue
		}
		seen[id] = true
		if _, err := q.GetLabel(ctx, id); errors.Is(err, sql.ErrNoRows) {
			return validationError("unknown label id " + strconv.FormatInt(id, 10))
		} else if err != nil {
			return err
		}
	}
	if err := q.DeleteTaskLabels(ctx, taskID); err != nil {
		return err
	}
	for id := range seen {
		if err := q.InsertTaskLabel(ctx, dbq.InsertTaskLabelParams{TaskID: taskID, LabelID: id}); err != nil {
			return err
		}
	}
	return nil
}

func (s *server) listTasks(w http.ResponseWriter, r *http.Request) {
	p, ok := s.loadProject(w, r, "id")
	if !ok {
		return
	}
	qs := r.URL.Query()
	arg := dbq.ListTasksParams{Pid: p.ID, Priority: -1}
	if v := qs.Get("status"); v != "" {
		if err := validStatus(v); err != nil {
			fail(w, r, err)
			return
		}
		arg.Status = v
	}
	if v := qs.Get("priority"); v != "" {
		n, err := strconv.ParseInt(v, 10, 64)
		if err != nil || validPriority(n) != nil {
			fail(w, r, validationError("priority must be 0-4"))
			return
		}
		arg.Priority = n
	}
	if v := qs.Get("label"); v != "" {
		n, err := strconv.ParseInt(v, 10, 64)
		if err != nil || n <= 0 {
			fail(w, r, validationError("label must be a label id"))
			return
		}
		arg.LabelID = n
	}
	switch v := qs.Get("sprint"); v {
	case "":
	case "backlog", "active":
		arg.SprintMode = v
	default:
		n, err := strconv.ParseInt(v, 10, 64)
		if err != nil || n <= 0 {
			fail(w, r, validationError("sprint must be a sprint id, backlog or active"))
			return
		}
		arg.SprintMode, arg.SprintID = "id", sql.NullInt64{Int64: n, Valid: true}
	}
	sortBy := qs.Get("sort")
	switch sortBy {
	case "", "rank", "priority", "due", "created", "updated":
	default:
		fail(w, r, validationError("sort must be rank, priority, due, created or updated"))
		return
	}
	rows, err := s.Q.ListTasks(r.Context(), arg)
	if err != nil {
		fail(w, r, err)
		return
	}
	sortTasks(rows, sortBy)
	pairs, err := s.Q.ListProjectTaskLabels(r.Context(), p.ID)
	if err != nil {
		fail(w, r, err)
		return
	}
	labels := map[int64][]int64{}
	for _, tl := range pairs {
		labels[tl.TaskID] = append(labels[tl.TaskID], tl.LabelID)
	}
	out := make([]taskJSON, 0, len(rows))
	for _, t := range rows {
		out = append(out, toTaskJSON(t, p.Key, labels[t.ID]))
	}
	writeJSON(w, http.StatusOK, out)
}

// sortTasks reorders rows (already rank-ordered) by the requested key; rank breaks ties.
func sortTasks(rows []dbq.Task, by string) {
	var less func(a, b dbq.Task) (lt, eq bool)
	switch by {
	case "priority": // highest first
		less = func(a, b dbq.Task) (bool, bool) { return a.Priority > b.Priority, a.Priority == b.Priority }
	case "due": // earliest first, no due date last
		less = func(a, b dbq.Task) (bool, bool) {
			switch {
			case a.DueDate.Valid && b.DueDate.Valid:
				return a.DueDate.String < b.DueDate.String, a.DueDate.String == b.DueDate.String
			case a.DueDate.Valid != b.DueDate.Valid:
				return a.DueDate.Valid, false
			}
			return false, true
		}
	case "created": // newest first
		less = func(a, b dbq.Task) (bool, bool) { return a.CreatedAt > b.CreatedAt, a.CreatedAt == b.CreatedAt }
	case "updated": // most recently changed first
		less = func(a, b dbq.Task) (bool, bool) { return a.UpdatedAt > b.UpdatedAt, a.UpdatedAt == b.UpdatedAt }
	default:
		return
	}
	sort.SliceStable(rows, func(i, j int) bool {
		lt, _ := less(rows[i], rows[j])
		return lt
	})
}

func (s *server) createTask(w http.ResponseWriter, r *http.Request) {
	p, ok := s.loadProject(w, r, "id")
	if !ok {
		return
	}
	var b struct {
		Title       string  `json:"title"`
		Description *string `json:"description"`
		Status      *string `json:"status"`
		Priority    *int64  `json:"priority"`
		DueDate     *string `json:"dueDate"`
		SprintID    *int64  `json:"sprintId"`
		LabelIDs    []int64 `json:"labelIds"`
	}
	if err := readJSON(r, &b); err != nil {
		fail(w, r, validationError(err.Error()))
		return
	}
	now := time.Now().UTC().Format(time.RFC3339)
	t := dbq.Task{ProjectID: p.ID, Status: "backlog", CreatedAt: now, UpdatedAt: now}
	var err error
	if t.Title, err = validTitle(b.Title); err != nil {
		fail(w, r, err)
		return
	}
	if b.Description != nil {
		t.Description = *b.Description
	}
	if b.Priority != nil {
		if err := validPriority(*b.Priority); err != nil {
			fail(w, r, err)
			return
		}
		t.Priority = *b.Priority
	}
	if b.DueDate != nil {
		if t.DueDate, err = parseDueDate(*b.DueDate); err != nil {
			fail(w, r, err)
			return
		}
	}
	if b.Status != nil {
		if err := validStatus(*b.Status); err != nil {
			fail(w, r, err)
			return
		}
		// A new task has no sprint yet, so setStatus does not touch the database here.
		if err := setStatus(r.Context(), s.Q, &t, *b.Status, now); err != nil {
			fail(w, r, err)
			return
		}
	}
	var created taskJSON
	err = s.inTx(r.Context(), func(q *dbq.Queries) error {
		if err := setSprint(r.Context(), q, &t, b.SprintID); err != nil {
			return err
		}
		var err error
		if t.Number, err = q.NextTaskNumber(r.Context(), p.ID); err != nil {
			return err
		}
		maxRank, err := q.MaxTaskRank(r.Context(), p.ID)
		if err != nil {
			return err
		}
		t.Rank = rank.Between(maxRank, "")
		row, err := q.InsertTask(r.Context(), dbq.InsertTaskParams{
			ProjectID: t.ProjectID, Number: t.Number, Title: t.Title, Description: t.Description,
			Status: t.Status, Priority: t.Priority, DueDate: t.DueDate, SprintID: t.SprintID,
			Rank: t.Rank, CreatedAt: t.CreatedAt, UpdatedAt: t.UpdatedAt, ClosedAt: t.ClosedAt,
		})
		if err != nil {
			return err
		}
		if err := replaceLabels(r.Context(), q, row.ID, b.LabelIDs); err != nil {
			return err
		}
		created, err = s.loadTask(r.Context(), q, row.ID)
		return err
	})
	if err != nil {
		fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

// parseTaskKey splits "elm-12" into the upper-cased project key and number.
func parseTaskKey(k string) (string, int64, bool) {
	i := strings.LastIndex(k, "-")
	if i <= 0 {
		return "", 0, false
	}
	n, err := strconv.ParseInt(k[i+1:], 10, 64)
	if err != nil || n <= 0 {
		return "", 0, false
	}
	return strings.ToUpper(k[:i]), n, true
}

func (s *server) getTask(w http.ResponseWriter, r *http.Request) {
	key, num, ok := parseTaskKey(chi.URLParam(r, "key"))
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "task not found")
		return
	}
	t, err := s.Q.GetTaskByKey(r.Context(), dbq.GetTaskByKeyParams{Key: key, Number: num})
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not_found", "task not found")
			return
		}
		fail(w, r, err)
		return
	}
	tj, err := s.loadTask(r.Context(), s.Q, t.ID)
	if err != nil {
		fail(w, r, err)
		return
	}
	subs, err := s.Q.ListSubtasks(r.Context(), t.ID)
	if err != nil {
		fail(w, r, err)
		return
	}
	out := taskDetailJSON{taskJSON: tj, Subtasks: make([]subtaskJSON, 0, len(subs))}
	for _, st := range subs {
		out.Subtasks = append(out.Subtasks, toSubtaskJSON(st))
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *server) patchTask(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "task not found")
		return
	}
	var b struct {
		Title       *string           `json:"title"`
		Description *string           `json:"description"`
		Status      *string           `json:"status"`
		Priority    *int64            `json:"priority"`
		DueDate     Optional[string]  `json:"dueDate"`
		SprintID    Optional[int64]   `json:"sprintId"`
		LabelIDs    Optional[[]int64] `json:"labelIds"`
	}
	if err := readJSON(r, &b); err != nil {
		fail(w, r, validationError(err.Error()))
		return
	}
	var out taskJSON
	err := s.inTx(r.Context(), func(q *dbq.Queries) error {
		t, err := q.GetTask(r.Context(), id)
		if err != nil {
			return err
		}
		now := time.Now().UTC().Format(time.RFC3339)
		if b.Title != nil {
			if t.Title, err = validTitle(*b.Title); err != nil {
				return err
			}
		}
		if b.Description != nil {
			t.Description = *b.Description
		}
		if b.Priority != nil {
			if err := validPriority(*b.Priority); err != nil {
				return err
			}
			t.Priority = *b.Priority
		}
		if b.DueDate.Set {
			t.DueDate = sql.NullString{}
			if !b.DueDate.Null {
				if t.DueDate, err = parseDueDate(b.DueDate.Value); err != nil {
					return err
				}
			}
		}
		if b.Status != nil {
			if err := validStatus(*b.Status); err != nil {
				return err
			}
			if err := setStatus(r.Context(), q, &t, *b.Status, now); err != nil {
				return err
			}
		}
		if b.SprintID.Set {
			var sid *int64
			if !b.SprintID.Null {
				sid = &b.SprintID.Value
			}
			if err := setSprint(r.Context(), q, &t, sid); err != nil {
				return err
			}
		}
		if b.LabelIDs.Set {
			if b.LabelIDs.Null {
				return validationError("labelIds must not be null")
			}
			if err := replaceLabels(r.Context(), q, t.ID, b.LabelIDs.Value); err != nil {
				return err
			}
		}
		t.UpdatedAt = now
		if err := saveTask(r.Context(), q, t); err != nil {
			return err
		}
		out, err = s.loadTask(r.Context(), q, t.ID)
		return err
	})
	if err != nil {
		fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func saveTask(ctx context.Context, q *dbq.Queries, t dbq.Task) error {
	_, err := q.UpdateTask(ctx, dbq.UpdateTaskParams{
		ID: t.ID, Title: t.Title, Description: t.Description, Status: t.Status, Priority: t.Priority,
		DueDate: t.DueDate, SprintID: t.SprintID, Rank: t.Rank, UpdatedAt: t.UpdatedAt, ClosedAt: t.ClosedAt,
	})
	return err
}

func (s *server) deleteTask(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "task not found")
		return
	}
	if _, err := s.Q.GetTask(r.Context(), id); err != nil {
		fail(w, r, err)
		return
	}
	if err := s.Q.DeleteTask(r.Context(), id); err != nil {
		fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// neighborRank returns the rank of a sibling task named in a move request.
func neighborRank(ctx context.Context, q *dbq.Queries, self dbq.Task, id *int64) (string, error) {
	if id == nil {
		return "", nil
	}
	n, err := q.GetTask(ctx, *id)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && (n.ProjectID != self.ProjectID || n.ID == self.ID)) {
		return "", validationError("beforeId/afterId must be other tasks of the same project")
	}
	return n.Rank, err
}

// moveTask changes status/sprint and/or position. beforeId is the task that should end up above
// the moved task, afterId the one below; either may be omitted (top/bottom of the list).
func (s *server) moveTask(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "task not found")
		return
	}
	var b struct {
		Status   *string         `json:"status"`
		SprintID Optional[int64] `json:"sprintId"`
		BeforeID *int64          `json:"beforeId"`
		AfterID  *int64          `json:"afterId"`
	}
	if err := readJSON(r, &b); err != nil {
		fail(w, r, validationError(err.Error()))
		return
	}
	var out taskJSON
	err := s.inTx(r.Context(), func(q *dbq.Queries) error {
		t, err := q.GetTask(r.Context(), id)
		if err != nil {
			return err
		}
		now := time.Now().UTC().Format(time.RFC3339)
		if b.Status != nil {
			if err := validStatus(*b.Status); err != nil {
				return err
			}
			if err := setStatus(r.Context(), q, &t, *b.Status, now); err != nil {
				return err
			}
		}
		if b.SprintID.Set {
			var sid *int64
			if !b.SprintID.Null {
				sid = &b.SprintID.Value
			}
			if err := setSprint(r.Context(), q, &t, sid); err != nil {
				return err
			}
		}
		if b.BeforeID != nil || b.AfterID != nil {
			lo, err := neighborRank(r.Context(), q, t, b.BeforeID)
			if err != nil {
				return err
			}
			hi, err := neighborRank(r.Context(), q, t, b.AfterID)
			if err != nil {
				return err
			}
			if lo != "" && hi != "" && lo >= hi {
				return validationError("beforeId must rank above afterId")
			}
			t.Rank = rank.Between(lo, hi)
		}
		t.UpdatedAt = now
		if err := saveTask(r.Context(), q, t); err != nil {
			return err
		}
		out, err = s.loadTask(r.Context(), q, t.ID)
		return err
	})
	if err != nil {
		fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}
