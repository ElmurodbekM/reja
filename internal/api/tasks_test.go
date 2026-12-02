package api

import (
	"fmt"
	"strings"
	"testing"
)

type taskResp struct {
	ID, ProjectID, Number int64
	Key, Title            string
	Description, Status   string
	Priority              int
	DueDate               *string
	SprintID              *int64
	Rank                  string
	LabelIDs              []int64
	CreatedAt, UpdatedAt  string
	ClosedAt              *string
	Subtasks              []map[string]any
}

func createTask(t *testing.T, c *client, projectID int64, body map[string]any) taskResp {
	t.Helper()
	r := c.do("POST", fmt.Sprintf("/projects/%d/tasks", projectID), body)
	if r.StatusCode != 201 {
		t.Fatalf("create task: status %d", r.StatusCode)
	}
	return decode[taskResp](t, r)
}

func patchTask(t *testing.T, c *client, id int64, body map[string]any) (*taskResp, int) {
	t.Helper()
	r := c.do("PATCH", fmt.Sprintf("/tasks/%d", id), body)
	if r.StatusCode != 200 {
		return nil, r.StatusCode
	}
	got := decode[taskResp](t, r)
	return &got, 200
}

func listTasks(t *testing.T, c *client, projectID int64, query string) []taskResp {
	t.Helper()
	r := c.do("GET", fmt.Sprintf("/projects/%d/tasks%s", projectID, query), nil)
	if r.StatusCode != 200 {
		t.Fatalf("list tasks: status %d", r.StatusCode)
	}
	return decode[[]taskResp](t, r)
}

func titles(ts []taskResp) string {
	var s []string
	for _, x := range ts {
		s = append(s, x.Title)
	}
	return strings.Join(s, ",")
}

func newProject(t *testing.T, c *client) projectResp {
	return createProject(t, c, map[string]any{"key": "ELM", "name": "ELMIX"})
}

func TestCreateTaskKeyAndDefaults(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	task := createTask(t, c, p.ID, map[string]any{"title": "  First "})
	if task.Key != "ELM-1" || task.Number != 1 || task.Title != "First" || task.Status != "backlog" ||
		task.Priority != 0 || task.Rank == "" || task.ProjectID != p.ID || task.LabelIDs == nil ||
		task.DueDate != nil || task.SprintID != nil || task.ClosedAt != nil || task.CreatedAt == "" {
		t.Fatalf("unexpected task: %+v", task)
	}
}

func TestTaskNumberNotReused(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	var last taskResp
	for i := 0; i < 3; i++ {
		last = createTask(t, c, p.ID, map[string]any{"title": "t"})
	}
	if r := c.do("DELETE", fmt.Sprintf("/tasks/%d", last.ID), nil); r.StatusCode != 204 {
		t.Fatalf("delete: %d", r.StatusCode)
	}
	if next := createTask(t, c, p.ID, map[string]any{"title": "t"}); next.Key != "ELM-4" {
		t.Fatalf("want ELM-4, got %s", next.Key)
	}
	if r := c.do("DELETE", "/tasks/9999", nil); r.StatusCode != 404 {
		t.Fatalf("delete missing: want 404, got %d", r.StatusCode)
	}
}

func TestGetTaskByKeyCaseInsensitive(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	createTask(t, c, p.ID, map[string]any{"title": "t"})
	r := c.do("GET", "/tasks/elm-1", nil)
	got := decode[taskResp](t, r)
	if r.StatusCode != 200 || got.Key != "ELM-1" || got.Subtasks == nil || len(got.Subtasks) != 0 {
		t.Fatalf("got %d %+v", r.StatusCode, got)
	}
	for _, k := range []string{"ELM-2", "XX-1", "ELM", "ELM-x", "-1"} {
		if r := c.do("GET", "/tasks/"+k, nil); r.StatusCode != 404 {
			t.Errorf("%s: want 404, got %d", k, r.StatusCode)
		}
	}
}

func TestDoneSetsClosedAt(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	task := createTask(t, c, p.ID, map[string]any{"title": "t"})
	got, _ := patchTask(t, c, task.ID, map[string]any{"status": "done"})
	if got.Status != "done" || got.ClosedAt == nil {
		t.Fatalf("want closedAt set: %+v", got)
	}
	got, _ = patchTask(t, c, task.ID, map[string]any{"status": "todo"})
	if got.Status != "todo" || got.ClosedAt != nil {
		t.Fatalf("want closedAt cleared: %+v", got)
	}
	if _, code := patchTask(t, c, task.ID, map[string]any{"status": "bogus"}); code != 400 {
		t.Fatalf("bad status: want 400, got %d", code)
	}
	if d := createTask(t, c, p.ID, map[string]any{"title": "d", "status": "done"}); d.ClosedAt == nil {
		t.Fatalf("created as done must have closedAt")
	}
}

func TestPatchDueDateNullClears(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	task := createTask(t, c, p.ID, map[string]any{"title": "t"})
	got, _ := patchTask(t, c, task.ID, map[string]any{"dueDate": "2026-12-05"})
	if got.DueDate == nil || *got.DueDate != "2026-12-05" {
		t.Fatalf("due not set: %+v", got.DueDate)
	}
	got, _ = patchTask(t, c, task.ID, map[string]any{"title": "other"})
	if got.DueDate == nil {
		t.Fatalf("absent dueDate must leave it unchanged")
	}
	got, _ = patchTask(t, c, task.ID, map[string]any{"dueDate": nil})
	if got.DueDate != nil {
		t.Fatalf("null must clear: %+v", got.DueDate)
	}
	for _, bad := range []string{"05.12.2026", "2026-13-01", "2026-2-3", ""} {
		if _, code := patchTask(t, c, task.ID, map[string]any{"dueDate": bad}); code != 400 {
			t.Errorf("%q: want 400, got %d", bad, code)
		}
	}
}

func TestTitleValidation(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	path := fmt.Sprintf("/projects/%d/tasks", p.ID)
	for _, title := range []string{"", "   ", strings.Repeat("a", 501)} {
		if r := c.do("POST", path, map[string]any{"title": title}); r.StatusCode != 400 {
			t.Errorf("title len %d: want 400, got %d", len(title), r.StatusCode)
		}
	}
	task := createTask(t, c, p.ID, map[string]any{"title": strings.Repeat("a", 500)})
	if _, code := patchTask(t, c, task.ID, map[string]any{"title": "  "}); code != 400 {
		t.Fatalf("patch blank title: want 400, got %d", code)
	}
	if _, code := patchTask(t, c, task.ID, map[string]any{"priority": 5}); code != 400 {
		t.Fatalf("priority 5: want 400, got %d", code)
	}
	if r := c.do("POST", path, map[string]any{"title": "x", "labelIds": []int64{999}}); r.StatusCode != 400 {
		t.Fatalf("unknown label: want 400, got %d", r.StatusCode)
	}
}

func TestMoveBetweenNeighbors(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	a := createTask(t, c, p.ID, map[string]any{"title": "A"})
	b := createTask(t, c, p.ID, map[string]any{"title": "B"})
	cc := createTask(t, c, p.ID, map[string]any{"title": "C"})
	r := c.do("POST", fmt.Sprintf("/tasks/%d/move", cc.ID), map[string]any{"beforeId": a.ID, "afterId": b.ID})
	if r.StatusCode != 200 {
		t.Fatalf("move: %d", r.StatusCode)
	}
	if got := titles(listTasks(t, c, p.ID, "?sort=rank")); got != "A,C,B" {
		t.Fatalf("order: %s", got)
	}
	if r := c.do("POST", fmt.Sprintf("/tasks/%d/move", cc.ID), map[string]any{"beforeId": b.ID, "afterId": a.ID}); r.StatusCode != 400 {
		t.Fatalf("inverted neighbors: want 400, got %d", r.StatusCode)
	}
	if r := c.do("POST", fmt.Sprintf("/tasks/%d/move", cc.ID), map[string]any{"beforeId": cc.ID}); r.StatusCode != 400 {
		t.Fatalf("self neighbor: want 400, got %d", r.StatusCode)
	}
	other := createProject(t, c, map[string]any{"key": "OTH", "name": "O"})
	o := createTask(t, c, other.ID, map[string]any{"title": "O"})
	if r := c.do("POST", fmt.Sprintf("/tasks/%d/move", cc.ID), map[string]any{"beforeId": o.ID}); r.StatusCode != 400 {
		t.Fatalf("cross-project neighbor: want 400, got %d", r.StatusCode)
	}
}

func TestMoveToTopAndBottom(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	a := createTask(t, c, p.ID, map[string]any{"title": "A"})
	b := createTask(t, c, p.ID, map[string]any{"title": "B"})
	cc := createTask(t, c, p.ID, map[string]any{"title": "C"})
	c.do("POST", fmt.Sprintf("/tasks/%d/move", cc.ID), map[string]any{"afterId": a.ID})
	if got := titles(listTasks(t, c, p.ID, "")); got != "C,A,B" {
		t.Fatalf("to top: %s", got)
	}
	c.do("POST", fmt.Sprintf("/tasks/%d/move", cc.ID), map[string]any{"beforeId": b.ID})
	if got := titles(listTasks(t, c, p.ID, "")); got != "A,B,C" {
		t.Fatalf("to bottom: %s", got)
	}
	r := c.do("POST", fmt.Sprintf("/tasks/%d/move", a.ID), map[string]any{"status": "in_progress"})
	if got := decode[taskResp](t, r); got.Status != "in_progress" || got.Rank != a.Rank {
		t.Fatalf("status-only move must keep rank: %+v", got)
	}
}

func TestListFilters(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	l := createLabel(t, c, "Bug")
	createTask(t, c, p.ID, map[string]any{"title": "A", "priority": 3, "labelIds": []int64{l.ID}})
	createTask(t, c, p.ID, map[string]any{"title": "B", "status": "done", "dueDate": "2026-01-02"})
	createTask(t, c, p.ID, map[string]any{"title": "C", "priority": 3, "status": "todo", "dueDate": "2026-01-01"})
	cases := map[string]string{
		"?status=done":                 "B",
		"?status=backlog":              "A",
		"?priority=3":                  "A,C",
		"?priority=0":                  "B",
		fmt.Sprintf("?label=%d", l.ID): "A",
		"?sprint=backlog":              "A,B,C",
		"?sprint=active":               "",
		"?sprint=999":                  "",
		"?priority=3&status=todo":      "C",
		"?sort=priority":               "A,C,B",
		"?sort=due":                    "C,B,A",
		"?sort=created":                "",
	}
	for q, want := range cases {
		if q == "?sort=created" { // same-second timestamps tie; only check validity
			listTasks(t, c, p.ID, q)
			continue
		}
		if got := titles(listTasks(t, c, p.ID, q)); got != want {
			t.Errorf("%s: want %q, got %q", q, want, got)
		}
	}
	for _, q := range []string{"?status=x", "?priority=9", "?label=x", "?sprint=x", "?sort=x"} {
		if r := c.do("GET", fmt.Sprintf("/projects/%d/tasks%s", p.ID, q), nil); r.StatusCode != 400 {
			t.Errorf("%s: want 400, got %d", q, r.StatusCode)
		}
	}
	if r := c.do("GET", "/projects/999/tasks", nil); r.StatusCode != 404 {
		t.Errorf("missing project: want 404, got %d", r.StatusCode)
	}
}

func TestPatchLabelsReplaceSet(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	l1, l2 := createLabel(t, c, "One"), createLabel(t, c, "Two")
	task := createTask(t, c, p.ID, map[string]any{"title": "t", "labelIds": []int64{l1.ID}})
	got, _ := patchTask(t, c, task.ID, map[string]any{"labelIds": []int64{l2.ID, l2.ID}})
	if len(got.LabelIDs) != 1 || got.LabelIDs[0] != l2.ID {
		t.Fatalf("labels: %+v", got.LabelIDs)
	}
	got, _ = patchTask(t, c, task.ID, map[string]any{"labelIds": []int64{}})
	if got.LabelIDs == nil || len(got.LabelIDs) != 0 {
		t.Fatalf("labels: %+v", got.LabelIDs)
	}
}

func TestTasksRequireAuth(t *testing.T) {
	c := newAnonClient(t)
	for _, path := range []string{"/labels", "/projects/1/tasks", "/tasks/ELM-1"} {
		if r := c.do("GET", path, nil); r.StatusCode != 401 {
			t.Errorf("%s: want 401, got %d", path, r.StatusCode)
		}
	}
}
