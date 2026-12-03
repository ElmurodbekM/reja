package api

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode"

	dbq "github.com/ElmurodbekM/reja/internal/db/sqlc"
)

const (
	boardDoneRetention = 14 * 24 * time.Hour
	searchLimit        = 20
)

var taskKeyRe = regexp.MustCompile(`^[A-Za-z]{2,5}-\d+$`)

// now returns the server clock (injectable for tests).
func (s *server) now() time.Time {
	if s.Now != nil {
		return s.Now()
	}
	return time.Now()
}

// tasksJSON converts rows (possibly from several projects) to their API form, loading project
// keys and label ids in two queries.
func (s *server) tasksJSON(ctx context.Context, rows []dbq.Task) ([]taskJSON, error) {
	out := make([]taskJSON, 0, len(rows))
	if len(rows) == 0 {
		return out, nil
	}
	projects, err := s.Q.ListProjects(ctx, 1)
	if err != nil {
		return nil, err
	}
	keys := make(map[int64]string, len(projects))
	for _, p := range projects {
		keys[p.ID] = p.Key
	}
	pairs, err := s.Q.ListAllTaskLabels(ctx)
	if err != nil {
		return nil, err
	}
	labels := map[int64][]int64{}
	for _, tl := range pairs {
		labels[tl.TaskID] = append(labels[tl.TaskID], tl.LabelID)
	}
	for _, t := range rows {
		out = append(out, toTaskJSON(t, keys[t.ProjectID], labels[t.ID]))
	}
	return out, nil
}

func (s *server) today(w http.ResponseWriter, r *http.Request) {
	date := r.URL.Query().Get("date")
	if _, err := parseDate("date", date); err != nil {
		fail(w, r, err)
		return
	}
	rows, err := s.Q.ListTodayCandidates(r.Context(), sql.NullString{String: date, Valid: true})
	if err != nil {
		fail(w, r, err)
		return
	}
	all, err := s.tasksJSON(r.Context(), rows)
	if err != nil {
		fail(w, r, err)
		return
	}
	// Candidates arrive sorted; each task lands in the first group it qualifies for.
	out := struct {
		Overdue    []taskJSON `json:"overdue"`
		DueToday   []taskJSON `json:"dueToday"`
		InProgress []taskJSON `json:"inProgress"`
	}{[]taskJSON{}, []taskJSON{}, []taskJSON{}}
	for _, t := range all {
		switch {
		case t.DueDate != nil && *t.DueDate < date:
			out.Overdue = append(out.Overdue, t)
		case t.DueDate != nil && *t.DueDate == date:
			out.DueToday = append(out.DueToday, t)
		default:
			out.InProgress = append(out.InProgress, t)
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *server) board(w http.ResponseWriter, r *http.Request) {
	p, ok := s.loadProject(w, r, "id")
	if !ok {
		return
	}
	ctx := r.Context()
	var sprint *sprintJSON
	var rows []dbq.Task
	active, err := s.Q.ListSprintsWithCounts(ctx, dbq.ListSprintsWithCountsParams{Pid: p.ID, State: "active"})
	if err == nil && len(active) > 0 {
		sj := toSprintJSON(dbq.GetSprintWithCountsRow(active[0]))
		sprint = &sj
		rows, err = s.Q.ListTasks(ctx, dbq.ListTasksParams{
			Pid: p.ID, Priority: -1, SprintMode: "id", SprintID: sql.NullInt64{Int64: sj.ID, Valid: true},
		})
	} else if err == nil {
		cutoff := s.now().UTC().Add(-boardDoneRetention).Format(time.RFC3339)
		rows, err = s.Q.ListBoardTasksNoSprint(ctx, dbq.ListBoardTasksNoSprintParams{
			Pid: p.ID, Cutoff: sql.NullString{String: cutoff, Valid: true},
		})
	}
	if err != nil {
		fail(w, r, err)
		return
	}
	tasks, err := s.tasksJSON(ctx, rows)
	if err != nil {
		fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sprint": sprint, "tasks": tasks})
}

// ftsQuery turns free text into an FTS5 prefix query: every whitespace-separated term is quoted
// (neutralizing FTS syntax) and gets a "*" suffix. Terms without a letter or digit are dropped.
// It returns "" when nothing searchable remains.
func ftsQuery(q string) string {
	var terms []string
	for _, f := range strings.Fields(q) {
		if !strings.ContainsFunc(f, func(r rune) bool { return unicode.IsLetter(r) || unicode.IsDigit(r) }) {
			continue
		}
		terms = append(terms, `"`+strings.ReplaceAll(f, `"`, `""`)+`"*`)
	}
	return strings.Join(terms, " ")
}

// searchFTS runs the full-text match by hand: sqlc cannot resolve the FTS5 table-valued MATCH.
func (s *server) searchFTS(ctx context.Context, match string) ([]dbq.Task, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT t.id, t.project_id, t.number, t.title, t.description, t.status,
		t.priority, t.due_date, t.sprint_id, t.rank, t.created_at, t.updated_at, t.closed_at
		FROM tasks_fts JOIN tasks t ON t.id = tasks_fts.rowid JOIN projects p ON p.id = t.project_id
		WHERE tasks_fts MATCH ? AND p.archived = 0
		ORDER BY tasks_fts.rank, t.id LIMIT ?`, match, searchLimit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []dbq.Task
	for rows.Next() {
		var t dbq.Task
		if err := rows.Scan(&t.ID, &t.ProjectID, &t.Number, &t.Title, &t.Description, &t.Status, &t.Priority,
			&t.DueDate, &t.SprintID, &t.Rank, &t.CreatedAt, &t.UpdatedAt, &t.ClosedAt); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

func (s *server) search(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	var rows []dbq.Task
	if taskKeyRe.MatchString(q) {
		if key, num, ok := parseTaskKey(q); ok {
			t, err := s.Q.GetTaskByKey(ctx, dbq.GetTaskByKeyParams{Key: key, Number: num})
			if err != nil && !errors.Is(err, sql.ErrNoRows) {
				fail(w, r, err)
				return
			}
			if err == nil {
				if p, err := s.Q.GetProject(ctx, t.ProjectID); err != nil {
					fail(w, r, err)
					return
				} else if p.Archived == 0 {
					rows = append(rows, t)
				}
			}
		}
	}
	if match := ftsQuery(q); match != "" {
		found, err := s.searchFTS(ctx, match)
		if err != nil {
			fail(w, r, err)
			return
		}
		for _, t := range found {
			if len(rows) >= searchLimit {
				break
			}
			if len(rows) == 0 || rows[0].ID != t.ID {
				rows = append(rows, t)
			}
		}
	}
	out, err := s.tasksJSON(ctx, rows)
	if err != nil {
		fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}
