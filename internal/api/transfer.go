package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"time"
)

const (
	exportVersion = 1
	maxImportBody = 50 << 20
)

// rankRe matches ranks rank.Between can work with: base-62 digits, not ending in '0' (a trailing
// zero leaves no room before the rank). Import is the only way foreign ranks enter the database.
var rankRe = regexp.MustCompile(`^[0-9A-Za-z]*[1-9A-Za-z]$`)

type exportSprint struct {
	ID        int64   `json:"id"`
	ProjectID int64   `json:"projectId"`
	Number    int64   `json:"number"`
	Name      string  `json:"name"`
	Goal      string  `json:"goal"`
	StartDate *string `json:"startDate"`
	EndDate   *string `json:"endDate"`
	State     string  `json:"state"`
}

// exportDoc is the portable backup format. Settings (password) and sessions are never included.
type exportDoc struct {
	Version    int            `json:"version"`
	ExportedAt string         `json:"exportedAt"`
	Projects   []projectJSON  `json:"projects"`
	Labels     []labelJSON    `json:"labels"`
	Sprints    []exportSprint `json:"sprints"`
	Tasks      []taskJSON     `json:"tasks"`
	Subtasks   []subtaskJSON  `json:"subtasks"`
}

func (s *server) exportData(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	// One read transaction so the document is a consistent snapshot.
	tx, err := s.DB.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		fail(w, r, err)
		return
	}
	defer tx.Rollback() //nolint:errcheck // read-only
	doc := exportDoc{
		Version:    exportVersion,
		ExportedAt: s.now().UTC().Format(time.RFC3339),
		Projects:   []projectJSON{}, Labels: []labelJSON{}, Sprints: []exportSprint{},
		Tasks: []taskJSON{}, Subtasks: []subtaskJSON{},
	}
	if err := readExport(ctx, tx, &doc); err != nil {
		fail(w, r, err)
		return
	}
	w.Header().Set("Content-Disposition", `attachment; filename="reja-export.json"`)
	writeJSON(w, http.StatusOK, doc)
}

func readExport(ctx context.Context, tx *sql.Tx, doc *exportDoc) error {
	keys := map[int64]string{}
	rows, err := tx.QueryContext(ctx, `SELECT id, key, name, icon, color, sprint_length_days, archived, next_number, created_at FROM projects ORDER BY id`)
	if err != nil {
		return err
	}
	for rows.Next() {
		var p projectJSON
		var archived int64
		if err := rows.Scan(&p.ID, &p.Key, &p.Name, &p.Icon, &p.Color, &p.SprintLengthDays, &archived, &p.NextNumber, &p.CreatedAt); err != nil {
			rows.Close()
			return err
		}
		p.Archived = archived != 0
		keys[p.ID] = p.Key
		doc.Projects = append(doc.Projects, p)
	}
	if err := closeRows(rows); err != nil {
		return err
	}

	if rows, err = tx.QueryContext(ctx, `SELECT id, name, color FROM labels ORDER BY id`); err != nil {
		return err
	}
	for rows.Next() {
		var l labelJSON
		if err := rows.Scan(&l.ID, &l.Name, &l.Color); err != nil {
			rows.Close()
			return err
		}
		doc.Labels = append(doc.Labels, l)
	}
	if err := closeRows(rows); err != nil {
		return err
	}

	if rows, err = tx.QueryContext(ctx, `SELECT id, project_id, number, name, goal, start_date, end_date, state FROM sprints ORDER BY id`); err != nil {
		return err
	}
	for rows.Next() {
		var sp exportSprint
		var start, end sql.NullString
		if err := rows.Scan(&sp.ID, &sp.ProjectID, &sp.Number, &sp.Name, &sp.Goal, &start, &end, &sp.State); err != nil {
			rows.Close()
			return err
		}
		if start.Valid {
			sp.StartDate = &start.String
		}
		if end.Valid {
			sp.EndDate = &end.String
		}
		doc.Sprints = append(doc.Sprints, sp)
	}
	if err := closeRows(rows); err != nil {
		return err
	}

	taskLabels := map[int64][]int64{}
	if rows, err = tx.QueryContext(ctx, `SELECT task_id, label_id FROM task_labels ORDER BY task_id, label_id`); err != nil {
		return err
	}
	for rows.Next() {
		var tid, lid int64
		if err := rows.Scan(&tid, &lid); err != nil {
			rows.Close()
			return err
		}
		taskLabels[tid] = append(taskLabels[tid], lid)
	}
	if err := closeRows(rows); err != nil {
		return err
	}

	if rows, err = tx.QueryContext(ctx, `SELECT id, project_id, number, title, description, status, priority, due_date, sprint_id, rank, created_at, updated_at, closed_at FROM tasks ORDER BY id`); err != nil {
		return err
	}
	for rows.Next() {
		var t taskJSON
		var due, closed sql.NullString
		var sprint sql.NullInt64
		if err := rows.Scan(&t.ID, &t.ProjectID, &t.Number, &t.Title, &t.Description, &t.Status, &t.Priority, &due, &sprint, &t.Rank, &t.CreatedAt, &t.UpdatedAt, &closed); err != nil {
			rows.Close()
			return err
		}
		t.Key = fmt.Sprintf("%s-%d", keys[t.ProjectID], t.Number)
		if due.Valid {
			t.DueDate = &due.String
		}
		if sprint.Valid {
			t.SprintID = &sprint.Int64
		}
		if closed.Valid {
			t.ClosedAt = &closed.String
		}
		t.LabelIDs = taskLabels[t.ID]
		if t.LabelIDs == nil {
			t.LabelIDs = []int64{}
		}
		doc.Tasks = append(doc.Tasks, t)
	}
	if err := closeRows(rows); err != nil {
		return err
	}

	if rows, err = tx.QueryContext(ctx, `SELECT id, task_id, title, done, position FROM subtasks ORDER BY id`); err != nil {
		return err
	}
	for rows.Next() {
		var st subtaskJSON
		var done int64
		if err := rows.Scan(&st.ID, &st.TaskID, &st.Title, &done, &st.Position); err != nil {
			rows.Close()
			return err
		}
		st.Done = done != 0
		doc.Subtasks = append(doc.Subtasks, st)
	}
	return closeRows(rows)
}

func closeRows(rows *sql.Rows) error {
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	return rows.Close()
}

func (s *server) importData(w http.ResponseWriter, r *http.Request) {
	var doc exportDoc
	// Dedicated decoder: backups are far larger than the 1 MiB cap readJSON applies.
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxImportBody))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&doc); err != nil {
		msg := "invalid JSON: " + err.Error()
		if errors.Is(err, io.EOF) {
			msg = "request body is empty"
		}
		fail(w, r, validationError(msg))
		return
	}
	if dec.More() {
		fail(w, r, validationError("invalid JSON: unexpected trailing data"))
		return
	}
	if doc.Version != exportVersion {
		fail(w, r, validationError(fmt.Sprintf("unsupported export version %d", doc.Version)))
		return
	}
	// A document missing a section must not silently wipe that data.
	if doc.Projects == nil || doc.Labels == nil || doc.Sprints == nil || doc.Tasks == nil || doc.Subtasks == nil {
		fail(w, r, validationError("projects, labels, sprints, tasks and subtasks arrays are all required"))
		return
	}

	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, r, err)
		return
	}
	defer tx.Rollback() //nolint:errcheck // no-op after commit
	if err := replaceAll(r.Context(), tx, &doc); err != nil {
		fail(w, r, err)
		return
	}
	if err := tx.Commit(); err != nil {
		fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// replaceAll wipes the domain tables (never settings or sessions) and inserts doc in FK order.
// Database errors on insert are reported as validation errors: they mean the file is inconsistent.
func replaceAll(ctx context.Context, tx *sql.Tx, doc *exportDoc) error {
	for _, tbl := range []string{"tasks", "sprints", "labels", "projects"} { // children cascade
		if _, err := tx.ExecContext(ctx, "DELETE FROM "+tbl); err != nil {
			return err
		}
	}
	reject := func(what string, id int64, err error) error {
		var ve validationError
		if errors.As(err, &ve) {
			return validationError(fmt.Sprintf("%s %d: %s", what, id, ve))
		}
		return validationError(fmt.Sprintf("%s %d: %v", what, id, err))
	}

	projectNext := map[int64]int64{}
	for _, p := range doc.Projects {
		if !projectKeyRe.MatchString(p.Key) {
			return reject("project", p.ID, validationError("key must be 2-5 capital letters"))
		}
		if _, ok := validName(p.Name); !ok {
			return reject("project", p.ID, validationError("invalid name"))
		}
		if p.Color != "" && !colorRe.MatchString(p.Color) {
			return reject("project", p.ID, validationError("invalid color"))
		}
		if !iconRe.MatchString(p.Icon) {
			return reject("project", p.ID, validationError("invalid icon"))
		}
		if !validSprintDays(p.SprintLengthDays) || p.NextNumber < 1 {
			return reject("project", p.ID, validationError("invalid sprintLengthDays or nextNumber"))
		}
		if err := validTimestamp(p.CreatedAt); err != nil {
			return reject("project", p.ID, err)
		}
		projectNext[p.ID] = p.NextNumber
		if _, err := tx.ExecContext(ctx, `INSERT INTO projects (id, key, name, icon, color, sprint_length_days, archived, next_number, created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
			p.ID, p.Key, p.Name, p.Icon, p.Color, p.SprintLengthDays, boolInt(p.Archived), p.NextNumber, p.CreatedAt); err != nil {
			return reject("project", p.ID, err)
		}
	}

	for _, l := range doc.Labels {
		if _, ok := validLabelName(l.Name); !ok {
			return reject("label", l.ID, validationError("invalid name"))
		}
		if l.Color != "" && !colorRe.MatchString(l.Color) {
			return reject("label", l.ID, validationError("invalid color"))
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO labels (id, name, color) VALUES (?,?,?)`, l.ID, l.Name, l.Color); err != nil {
			return reject("label", l.ID, err)
		}
	}

	sprintProject := map[int64]int64{}
	for _, sp := range doc.Sprints {
		if sp.State != "planned" && sp.State != "active" && sp.State != "completed" {
			return reject("sprint", sp.ID, validationError("state must be planned, active or completed"))
		}
		start, err := nullDate("startDate", sp.StartDate)
		if err != nil {
			return reject("sprint", sp.ID, err)
		}
		end, err := nullDate("endDate", sp.EndDate)
		if err != nil {
			return reject("sprint", sp.ID, err)
		}
		if err := checkDateOrder(start, end); err != nil {
			return reject("sprint", sp.ID, err)
		}
		sprintProject[sp.ID] = sp.ProjectID
		if _, err := tx.ExecContext(ctx, `INSERT INTO sprints (id, project_id, number, name, goal, start_date, end_date, state) VALUES (?,?,?,?,?,?,?,?)`,
			sp.ID, sp.ProjectID, sp.Number, sp.Name, sp.Goal, start, end, sp.State); err != nil {
			return reject("sprint", sp.ID, err)
		}
	}

	for _, t := range doc.Tasks {
		if _, err := validTitle(t.Title); err != nil {
			return reject("task", t.ID, err)
		}
		if err := validStatus(t.Status); err != nil {
			return reject("task", t.ID, err)
		}
		if err := validPriority(t.Priority); err != nil {
			return reject("task", t.ID, err)
		}
		if !rankRe.MatchString(t.Rank) {
			return reject("task", t.ID, validationError("rank must be base-62 digits without a trailing 0"))
		}
		if next, ok := projectNext[t.ProjectID]; ok && (t.Number < 1 || t.Number >= next) {
			return reject("task", t.ID, validationError("number must be below the project's nextNumber"))
		}
		due, err := nullDate("dueDate", t.DueDate)
		if err != nil {
			return reject("task", t.ID, err)
		}
		for _, ts := range []string{t.CreatedAt, t.UpdatedAt} {
			if err := validTimestamp(ts); err != nil {
				return reject("task", t.ID, err)
			}
		}
		var closed sql.NullString
		if t.ClosedAt != nil {
			if err := validTimestamp(*t.ClosedAt); err != nil {
				return reject("task", t.ID, err)
			}
			closed = sql.NullString{String: *t.ClosedAt, Valid: true}
		}
		var sprint sql.NullInt64
		if t.SprintID != nil {
			if pid, ok := sprintProject[*t.SprintID]; ok && pid != t.ProjectID {
				return reject("task", t.ID, validationError("sprint belongs to another project"))
			}
			sprint = sql.NullInt64{Int64: *t.SprintID, Valid: true}
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO tasks (id, project_id, number, title, description, status, priority, due_date, sprint_id, rank, created_at, updated_at, closed_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			t.ID, t.ProjectID, t.Number, t.Title, t.Description, t.Status, t.Priority, due, sprint, t.Rank, t.CreatedAt, t.UpdatedAt, closed); err != nil {
			return reject("task", t.ID, err)
		}
		for _, lid := range t.LabelIDs {
			if _, err := tx.ExecContext(ctx, `INSERT INTO task_labels (task_id, label_id) VALUES (?,?)`, t.ID, lid); err != nil {
				return reject("task", t.ID, err)
			}
		}
	}

	for _, st := range doc.Subtasks {
		if _, err := validTitle(st.Title); err != nil {
			return reject("subtask", st.ID, err)
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO subtasks (id, task_id, title, done, position) VALUES (?,?,?,?,?)`,
			st.ID, st.TaskID, st.Title, boolInt(st.Done), st.Position); err != nil {
			return reject("subtask", st.ID, err)
		}
	}

	_, err := tx.ExecContext(ctx, `INSERT INTO tasks_fts(tasks_fts) VALUES('rebuild')`)
	return err
}

func boolInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

func validTimestamp(s string) error {
	if _, err := time.Parse(time.RFC3339, s); err != nil {
		return validationError("timestamp must be RFC 3339")
	}
	return nil
}

func nullDate(field string, s *string) (sql.NullString, error) {
	if s == nil {
		return sql.NullString{}, nil
	}
	if _, err := parseDate(field, *s); err != nil {
		return sql.NullString{}, err
	}
	return sql.NullString{String: *s, Valid: true}, nil
}
