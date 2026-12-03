package api

import (
	"context"
	"net/http"
	"time"

	dbq "github.com/ElmurodbekM/reja/internal/db/sqlc"
)

func toSubtaskJSON(st dbq.Subtask) subtaskJSON {
	return subtaskJSON{st.ID, st.TaskID, st.Title, st.Done != 0, st.Position}
}

func touchTask(ctx context.Context, q *dbq.Queries, taskID int64) error {
	return q.TouchTask(ctx, dbq.TouchTaskParams{UpdatedAt: time.Now().UTC().Format(time.RFC3339), ID: taskID})
}

func (s *server) createSubtask(w http.ResponseWriter, r *http.Request) {
	taskID, ok := pathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "task not found")
		return
	}
	var b struct {
		Title string `json:"title"`
	}
	if err := readJSON(r, &b); err != nil {
		fail(w, r, validationError(err.Error()))
		return
	}
	var out subtaskJSON
	err := s.inTx(r.Context(), func(q *dbq.Queries) error {
		if _, err := q.GetTask(r.Context(), taskID); err != nil {
			return err
		}
		title, err := validTitle(b.Title)
		if err != nil {
			return err
		}
		pos, err := q.NextSubtaskPosition(r.Context(), taskID)
		if err != nil {
			return err
		}
		st, err := q.InsertSubtask(r.Context(), dbq.InsertSubtaskParams{TaskID: taskID, Title: title, Position: pos})
		if err != nil {
			return err
		}
		out = toSubtaskJSON(st)
		return touchTask(r.Context(), q, taskID)
	})
	if err != nil {
		fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (s *server) patchSubtask(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "subtask not found")
		return
	}
	var b struct {
		Title    *string `json:"title"`
		Done     *bool   `json:"done"`
		Position *int64  `json:"position"`
	}
	if err := readJSON(r, &b); err != nil {
		fail(w, r, validationError(err.Error()))
		return
	}
	var out subtaskJSON
	err := s.inTx(r.Context(), func(q *dbq.Queries) error {
		ctx := r.Context()
		st, err := q.GetSubtask(ctx, id)
		if err != nil {
			return err
		}
		if b.Title != nil {
			if st.Title, err = validTitle(*b.Title); err != nil {
				return err
			}
		}
		if b.Done != nil {
			st.Done = 0
			if *b.Done {
				st.Done = 1
			}
		}
		if b.Position != nil && *b.Position < 0 {
			return validationError("position must be >= 0")
		}
		if st, err = q.UpdateSubtask(ctx, dbq.UpdateSubtaskParams{Title: st.Title, Done: st.Done, ID: id}); err != nil {
			return err
		}
		if b.Position != nil {
			if err := moveSubtask(ctx, q, st, *b.Position); err != nil {
				return err
			}
			if st, err = q.GetSubtask(ctx, id); err != nil {
				return err
			}
		}
		out = toSubtaskJSON(st)
		return touchTask(ctx, q, st.TaskID)
	})
	if err != nil {
		fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

// moveSubtask places st at position pos (clamped to the end) among its task's subtasks and
// renumbers all of them 0..n-1.
func moveSubtask(ctx context.Context, q *dbq.Queries, st dbq.Subtask, pos int64) error {
	subs, err := q.ListSubtasks(ctx, st.TaskID)
	if err != nil {
		return err
	}
	ids := make([]int64, 0, len(subs))
	for _, o := range subs {
		if o.ID != st.ID {
			ids = append(ids, o.ID)
		}
	}
	if pos > int64(len(ids)) {
		pos = int64(len(ids))
	}
	ids = append(ids[:pos], append([]int64{st.ID}, ids[pos:]...)...)
	for i, id := range ids {
		if err := q.SetSubtaskPosition(ctx, dbq.SetSubtaskPositionParams{Position: int64(i), ID: id}); err != nil {
			return err
		}
	}
	return nil
}

func (s *server) deleteSubtask(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "subtask not found")
		return
	}
	err := s.inTx(r.Context(), func(q *dbq.Queries) error {
		st, err := q.GetSubtask(r.Context(), id)
		if err != nil {
			return err
		}
		if err := q.DeleteSubtask(r.Context(), id); err != nil {
			return err
		}
		return touchTask(r.Context(), q, st.TaskID)
	})
	if err != nil {
		fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
