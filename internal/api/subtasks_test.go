package api

import (
	"fmt"
	"testing"
	"time"
)

type subtaskResp struct {
	ID, TaskID, Position int64
	Title                string
	Done                 bool
}

func addSubtask(t *testing.T, c *client, taskID int64, title string) subtaskResp {
	t.Helper()
	r := c.do("POST", fmt.Sprintf("/tasks/%d/subtasks", taskID), map[string]any{"title": title})
	if r.StatusCode != 201 {
		t.Fatalf("add subtask: status %d", r.StatusCode)
	}
	return decode[subtaskResp](t, r)
}

func taskDetail(t *testing.T, c *client, key string) taskResp {
	t.Helper()
	r := c.do("GET", "/tasks/"+key, nil)
	if r.StatusCode != 200 {
		t.Fatalf("get task: status %d", r.StatusCode)
	}
	return decode[taskResp](t, r)
}

func subtaskOrder(tr taskResp) string {
	s := ""
	for i, st := range tr.Subtasks {
		if int(st["position"].(float64)) != i {
			s += "!"
		}
		s += st["title"].(string) + ","
	}
	return s
}

func TestAddSubtasksAppend(t *testing.T) {
	c := newClient(t)
	task := createTask(t, c, newProject(t, c).ID, map[string]any{"title": "T"})
	for i, title := range []string{" one ", "two", "three"} {
		st := addSubtask(t, c, task.ID, title)
		if st.Position != int64(i) || st.Done || st.TaskID != task.ID || st.ID == 0 {
			t.Fatalf("subtask %d: %+v", i, st)
		}
	}
	if got := subtaskOrder(taskDetail(t, c, task.Key)); got != "one,two,three," {
		t.Fatalf("order %q", got)
	}
	for _, bad := range []string{"  ", string(make([]rune, 501))} {
		if r := c.do("POST", fmt.Sprintf("/tasks/%d/subtasks", task.ID), map[string]any{"title": bad}); r.StatusCode != 400 {
			t.Fatalf("bad title: status %d", r.StatusCode)
		}
	}
	if r := c.do("POST", "/tasks/9999/subtasks", map[string]any{"title": "x"}); r.StatusCode != 404 {
		t.Fatalf("missing task: status %d", r.StatusCode)
	}
}

func TestToggleSubtask(t *testing.T) {
	c := newClient(t)
	task := createTask(t, c, newProject(t, c).ID, map[string]any{"title": "T"})
	st := addSubtask(t, c, task.ID, "a")
	time.Sleep(1100 * time.Millisecond)
	r := c.do("PATCH", fmt.Sprintf("/subtasks/%d", st.ID), map[string]any{"done": true})
	if r.StatusCode != 200 || !decode[subtaskResp](t, r).Done {
		t.Fatalf("toggle: status %d", r.StatusCode)
	}
	d := taskDetail(t, c, task.Key)
	if d.Subtasks[0]["done"] != true {
		t.Fatalf("done not persisted: %v", d.Subtasks)
	}
	if d.UpdatedAt <= task.UpdatedAt {
		t.Fatalf("parent updatedAt not bumped: %s vs %s", d.UpdatedAt, task.UpdatedAt)
	}
	r = c.do("PATCH", fmt.Sprintf("/subtasks/%d", st.ID), map[string]any{"title": " "})
	if r.StatusCode != 400 {
		t.Fatalf("empty title: status %d", r.StatusCode)
	}
}

func TestReorderSubtask(t *testing.T) {
	c := newClient(t)
	task := createTask(t, c, newProject(t, c).ID, map[string]any{"title": "T"})
	addSubtask(t, c, task.ID, "1")
	addSubtask(t, c, task.ID, "2")
	third := addSubtask(t, c, task.ID, "3")
	r := c.do("PATCH", fmt.Sprintf("/subtasks/%d", third.ID), map[string]any{"position": 0})
	if r.StatusCode != 200 || decode[subtaskResp](t, r).Position != 0 {
		t.Fatalf("reorder: status %d", r.StatusCode)
	}
	if got := subtaskOrder(taskDetail(t, c, task.Key)); got != "3,1,2," {
		t.Fatalf("order %q", got)
	}
	c.do("PATCH", fmt.Sprintf("/subtasks/%d", third.ID), map[string]any{"position": 99})
	if got := subtaskOrder(taskDetail(t, c, task.Key)); got != "1,2,3," {
		t.Fatalf("clamped order %q", got)
	}
	if r := c.do("PATCH", fmt.Sprintf("/subtasks/%d", third.ID), map[string]any{"position": -1}); r.StatusCode != 400 {
		t.Fatalf("negative position: status %d", r.StatusCode)
	}
}

func TestDeleteSubtask(t *testing.T) {
	c := newClient(t)
	task := createTask(t, c, newProject(t, c).ID, map[string]any{"title": "T"})
	st := addSubtask(t, c, task.ID, "a")
	if r := c.do("DELETE", fmt.Sprintf("/subtasks/%d", st.ID), nil); r.StatusCode != 204 {
		t.Fatalf("delete: status %d", r.StatusCode)
	}
	if r := c.do("DELETE", fmt.Sprintf("/subtasks/%d", st.ID), nil); r.StatusCode != 404 {
		t.Fatalf("delete again: status %d", r.StatusCode)
	}
}

func TestDeleteTaskCascadesSubtasks(t *testing.T) {
	c := newClient(t)
	task := createTask(t, c, newProject(t, c).ID, map[string]any{"title": "T"})
	st := addSubtask(t, c, task.ID, "a")
	if r := c.do("DELETE", fmt.Sprintf("/tasks/%d", task.ID), nil); r.StatusCode != 204 {
		t.Fatalf("delete task: status %d", r.StatusCode)
	}
	if r := c.do("PATCH", fmt.Sprintf("/subtasks/%d", st.ID), map[string]any{"done": true}); r.StatusCode != 404 {
		t.Fatalf("patch after cascade: status %d", r.StatusCode)
	}
}
