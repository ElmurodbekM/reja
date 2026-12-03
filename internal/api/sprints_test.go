package api

import (
	"fmt"
	"testing"
)

type sprintResp struct {
	ID, ProjectID, Number int64
	Name, Goal            string
	StartDate, EndDate    *string
	State                 string
	TaskCount, DoneCount  int
}

type completeResp struct {
	Completed sprintResp
	Next      *sprintResp
}

func addSprint(t *testing.T, c *client, projectID int64) sprintResp {
	t.Helper()
	r := c.do("POST", fmt.Sprintf("/projects/%d/sprints", projectID), map[string]any{})
	if r.StatusCode != 201 {
		t.Fatalf("create sprint: status %d", r.StatusCode)
	}
	return decode[sprintResp](t, r)
}

func startSprint(t *testing.T, c *client, id int64, body map[string]any) (*sprintResp, int) {
	t.Helper()
	r := c.do("POST", fmt.Sprintf("/sprints/%d/start", id), body)
	if r.StatusCode != 200 {
		return nil, r.StatusCode
	}
	s := decode[sprintResp](t, r)
	return &s, 200
}

func completeSprint(t *testing.T, c *client, id int64, body map[string]any) (*completeResp, int) {
	t.Helper()
	r := c.do("POST", fmt.Sprintf("/sprints/%d/complete", id), body)
	if r.StatusCode != 200 {
		return nil, r.StatusCode
	}
	cr := decode[completeResp](t, r)
	return &cr, 200
}

func sprintList(t *testing.T, c *client, projectID int64, query string) []sprintResp {
	t.Helper()
	r := c.do("GET", fmt.Sprintf("/projects/%d/sprints%s", projectID, query), nil)
	if r.StatusCode != 200 {
		t.Fatalf("list sprints: status %d", r.StatusCode)
	}
	return decode[[]sprintResp](t, r)
}

func TestCreateSprintNumbers(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	s1, s2 := addSprint(t, c, p.ID), addSprint(t, c, p.ID)
	if s1.Number != 1 || s2.Number != 2 || s1.State != "planned" || s1.Name != "" || s1.Goal != "" ||
		s1.StartDate != nil || s1.EndDate != nil || s1.ProjectID != p.ID {
		t.Fatalf("unexpected sprints: %+v %+v", s1, s2)
	}
	other := createProject(t, c, map[string]any{"key": "OTH", "name": "Other"})
	if o := addSprint(t, c, other.ID); o.Number != 1 {
		t.Fatalf("numbers are per project, got %d", o.Number)
	}
	if r := c.do("POST", "/projects/999/sprints", map[string]any{}); r.StatusCode != 404 {
		t.Fatalf("missing project: %d", r.StatusCode)
	}
}

func TestStartSprintDefaultDates(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	s := addSprint(t, c, p.ID)
	got, code := startSprint(t, c, s.ID, map[string]any{"today": "2026-11-25"})
	if code != 200 || got.State != "active" || *got.StartDate != "2026-11-25" || *got.EndDate != "2026-12-08" {
		t.Fatalf("got %d %+v", code, got)
	}
	// explicit dates and validation
	s2 := addSprint(t, c, p.ID)
	for name, body := range map[string]map[string]any{
		"missing today": {},
		"bad today":     {"today": "25-11-2026"},
		"bad start":     {"today": "2026-11-25", "startDate": "nope"},
		"bad end":       {"today": "2026-11-25", "endDate": "2026-13-01"},
		"end < start":   {"today": "2026-11-25", "startDate": "2026-12-01", "endDate": "2026-11-30"},
		"end < today":   {"today": "2026-11-25", "endDate": "2026-11-24"},
	} {
		if _, code := startSprint(t, c, s2.ID, body); code != 400 {
			t.Errorf("%s: want 400, got %d", name, code)
		}
	}
	completeSprint(t, c, s.ID, map[string]any{"today": "2026-12-08", "carryOver": "backlog"})
	got, code = startSprint(t, c, s2.ID, map[string]any{"today": "2026-12-09", "startDate": "2026-12-10", "endDate": "2026-12-12"})
	if code != 200 || *got.StartDate != "2026-12-10" || *got.EndDate != "2026-12-12" {
		t.Fatalf("explicit dates: %d %+v", code, got)
	}
}

func TestPatchSprint(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	s := addSprint(t, c, p.ID)
	path := fmt.Sprintf("/sprints/%d", s.ID)
	r := c.do("PATCH", path, map[string]any{"name": "Alpha", "goal": "Ship", "startDate": "2026-12-01", "endDate": "2026-12-14"})
	got := decode[sprintResp](t, r)
	if r.StatusCode != 200 || got.Name != "Alpha" || got.Goal != "Ship" || *got.StartDate != "2026-12-01" {
		t.Fatalf("patch: %d %+v", r.StatusCode, got)
	}
	if r := c.do("PATCH", path, map[string]any{"endDate": "2026-11-30"}); r.StatusCode != 400 {
		t.Fatalf("end < start: %d", r.StatusCode)
	}
	if r := c.do("PATCH", path, map[string]any{"startDate": "bad"}); r.StatusCode != 400 {
		t.Fatalf("bad date: %d", r.StatusCode)
	}
	got = decode[sprintResp](t, c.do("PATCH", path, map[string]any{"endDate": nil}))
	if got.EndDate != nil || got.Name != "Alpha" {
		t.Fatalf("null clears: %+v", got)
	}
	if r := c.do("PATCH", "/sprints/999", map[string]any{"name": "x"}); r.StatusCode != 404 {
		t.Fatalf("missing: %d", r.StatusCode)
	}
}

func TestOnlyOneActiveSprint(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	s1, s2 := addSprint(t, c, p.ID), addSprint(t, c, p.ID)
	if _, code := startSprint(t, c, s1.ID, map[string]any{"today": "2026-11-25"}); code != 200 {
		t.Fatalf("start 1: %d", code)
	}
	r := c.do("POST", fmt.Sprintf("/sprints/%d/start", s2.ID), map[string]any{"today": "2026-11-25"})
	var e errBody
	e = decode[errBody](t, r)
	if r.StatusCode != 409 || e.Error.Code != "conflict" {
		t.Fatalf("want 409 conflict, got %d %+v", r.StatusCode, e)
	}
	if _, code := startSprint(t, c, s1.ID, map[string]any{"today": "2026-11-25"}); code != 409 {
		t.Fatalf("restart active: %d", code)
	}
	// another project may have its own active sprint
	other := createProject(t, c, map[string]any{"key": "OTH", "name": "Other"})
	if _, code := startSprint(t, c, addSprint(t, c, other.ID).ID, map[string]any{"today": "2026-11-25"}); code != 200 {
		t.Fatalf("other project: %d", code)
	}
}

func TestAddBacklogTaskToSprintBecomesTodo(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	s := addSprint(t, c, p.ID)
	task := createTask(t, c, p.ID, map[string]any{"title": "t"})
	r := c.do("POST", fmt.Sprintf("/tasks/%d/move", task.ID), map[string]any{"sprintId": s.ID})
	got := decode[taskResp](t, r)
	if got.Status != "todo" || got.SprintID == nil || *got.SprintID != s.ID {
		t.Fatalf("into sprint: %+v", got)
	}
	r = c.do("POST", fmt.Sprintf("/tasks/%d/move", task.ID), map[string]any{"sprintId": nil})
	got = decode[taskResp](t, r)
	if got.Status != "todo" || got.SprintID != nil {
		t.Fatalf("back to backlog: %+v", got)
	}
}

func TestCreateTaskInSprintDefaultsTodo(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	s := addSprint(t, c, p.ID)
	task := createTask(t, c, p.ID, map[string]any{"title": "t", "sprintId": s.ID})
	if task.Status != "todo" || *task.SprintID != s.ID {
		t.Fatalf("got %+v", task)
	}
}

func seedSprint(t *testing.T, c *client, projectID int64) (sprintResp, []taskResp) {
	t.Helper()
	s := addSprint(t, c, projectID)
	var ts []taskResp
	for _, st := range []string{"done", "done", "todo"} {
		ts = append(ts, createTask(t, c, projectID, map[string]any{"title": st, "status": st, "sprintId": s.ID}))
	}
	if _, code := startSprint(t, c, s.ID, map[string]any{"today": "2026-11-25"}); code != 200 {
		t.Fatalf("start: %d", code)
	}
	return s, ts
}

func TestCompleteCarryOverNext(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	s, ts := seedSprint(t, c, p.ID)
	planned := addSprint(t, c, p.ID)
	cr, code := completeSprint(t, c, s.ID, map[string]any{"today": "2026-12-08", "carryOver": "next"})
	if code != 200 || cr.Completed.State != "completed" || cr.Next == nil || cr.Next.ID != planned.ID || cr.Next.TaskCount != 1 {
		t.Fatalf("got %d %+v", code, cr)
	}
	if cr.Completed.TaskCount != 2 || cr.Completed.DoneCount != 2 {
		t.Fatalf("completed counts: %+v", cr.Completed)
	}
	if got := taskDetail(t, c, ts[2].Key); got.SprintID == nil || *got.SprintID != planned.ID {
		t.Fatalf("open task: %+v", got)
	}
	if got := taskDetail(t, c, ts[0].Key); got.SprintID == nil || *got.SprintID != s.ID {
		t.Fatalf("done task must stay: %+v", got)
	}
	if _, code := completeSprint(t, c, s.ID, map[string]any{"today": "2026-12-08", "carryOver": "next"}); code != 409 {
		t.Fatalf("complete twice: %d", code)
	}
}

func TestCompleteCarryOverCreatesNext(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	s, ts := seedSprint(t, c, p.ID)
	cr, code := completeSprint(t, c, s.ID, map[string]any{"today": "2026-12-08", "carryOver": "next"})
	if code != 200 || cr.Next == nil || cr.Next.State != "planned" || cr.Next.Number != 2 || cr.Next.TaskCount != 1 {
		t.Fatalf("got %d %+v", code, cr)
	}
	if got := taskDetail(t, c, ts[2].Key); *got.SprintID != cr.Next.ID {
		t.Fatalf("open task: %+v", got)
	}
	if n := len(sprintList(t, c, p.ID, "")); n != 2 {
		t.Fatalf("want 2 sprints, got %d", n)
	}
}

func TestCompleteCarryOverBacklog(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	s, ts := seedSprint(t, c, p.ID)
	cr, code := completeSprint(t, c, s.ID, map[string]any{"today": "2026-12-08", "carryOver": "backlog"})
	if code != 200 || cr.Next != nil || cr.Completed.State != "completed" {
		t.Fatalf("got %d %+v", code, cr)
	}
	if got := taskDetail(t, c, ts[2].Key); got.SprintID != nil || got.Status != "todo" {
		t.Fatalf("open task: %+v", got)
	}
	if n := len(sprintList(t, c, p.ID, "")); n != 1 {
		t.Fatalf("no sprint should be created, got %d", n)
	}
}

func TestCompleteSprintValidation(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	s, _ := seedSprint(t, c, p.ID)
	for name, body := range map[string]map[string]any{
		"missing today": {"carryOver": "backlog"},
		"bad today":     {"today": "x", "carryOver": "backlog"},
		"bad carryOver": {"today": "2026-12-08", "carryOver": "later"},
		"no carryOver":  {"today": "2026-12-08"},
	} {
		if _, code := completeSprint(t, c, s.ID, body); code != 400 {
			t.Errorf("%s: want 400, got %d", name, code)
		}
	}
	planned := addSprint(t, c, p.ID)
	if _, code := completeSprint(t, c, planned.ID, map[string]any{"today": "2026-12-08", "carryOver": "backlog"}); code != 409 {
		t.Fatalf("complete planned: %d", code)
	}
}

func TestSprintCountsAndListOrder(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	s, _ := seedSprint(t, c, p.ID)
	list := sprintList(t, c, p.ID, "")
	if len(list) != 1 || list[0].TaskCount != 3 || list[0].DoneCount != 2 {
		t.Fatalf("counts: %+v", list)
	}
	p2 := addSprint(t, c, p.ID)
	p3 := addSprint(t, c, p.ID)
	completeSprint(t, c, s.ID, map[string]any{"today": "2026-12-08", "carryOver": "backlog"})
	list = sprintList(t, c, p.ID, "")
	// planned by number, then completed
	if len(list) != 3 || list[0].ID != p2.ID || list[1].ID != p3.ID || list[2].ID != s.ID {
		t.Fatalf("order: %+v", list)
	}
	if got := sprintList(t, c, p.ID, "?state=completed"); len(got) != 1 || got[0].ID != s.ID {
		t.Fatalf("filter: %+v", got)
	}
	if r := c.do("GET", fmt.Sprintf("/projects/%d/sprints?state=x", p.ID), nil); r.StatusCode != 400 {
		t.Fatalf("bad state: %d", r.StatusCode)
	}
}

func TestSprintListOrderActiveFirst(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	s1, s2, s3 := addSprint(t, c, p.ID), addSprint(t, c, p.ID), addSprint(t, c, p.ID)
	startSprint(t, c, s2.ID, map[string]any{"today": "2026-11-25"})
	completeSprint(t, c, s2.ID, map[string]any{"today": "2026-11-26", "carryOver": "backlog"})
	startSprint(t, c, s3.ID, map[string]any{"today": "2026-11-27"})
	list := sprintList(t, c, p.ID, "")
	if len(list) != 3 || list[0].ID != s3.ID || list[1].ID != s1.ID || list[2].ID != s2.ID {
		t.Fatalf("order: %+v", list)
	}
}

func TestDeletePlannedSprintOnly(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	s := addSprint(t, c, p.ID)
	task := createTask(t, c, p.ID, map[string]any{"title": "t", "sprintId": s.ID})
	if r := c.do("DELETE", fmt.Sprintf("/sprints/%d", s.ID), nil); r.StatusCode != 204 {
		t.Fatalf("delete planned: %d", r.StatusCode)
	}
	if got := taskDetail(t, c, task.Key); got.SprintID != nil {
		t.Fatalf("task must go to backlog: %+v", got)
	}
	if n := len(sprintList(t, c, p.ID, "")); n != 0 {
		t.Fatalf("sprint remains")
	}
	a := addSprint(t, c, p.ID)
	startSprint(t, c, a.ID, map[string]any{"today": "2026-11-25"})
	if r := c.do("DELETE", fmt.Sprintf("/sprints/%d", a.ID), nil); r.StatusCode != 409 {
		t.Fatalf("delete active: %d", r.StatusCode)
	}
	completeSprint(t, c, a.ID, map[string]any{"today": "2026-12-08", "carryOver": "backlog"})
	if r := c.do("DELETE", fmt.Sprintf("/sprints/%d", a.ID), nil); r.StatusCode != 409 {
		t.Fatalf("delete completed: %d", r.StatusCode)
	}
	if r := c.do("DELETE", "/sprints/999", nil); r.StatusCode != 404 {
		t.Fatalf("delete missing: %d", r.StatusCode)
	}
}

func TestCannotAddTaskToCompletedSprint(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	s, _ := seedSprint(t, c, p.ID)
	completeSprint(t, c, s.ID, map[string]any{"today": "2026-12-08", "carryOver": "backlog"})
	task := createTask(t, c, p.ID, map[string]any{"title": "t"})
	if _, code := patchTask(t, c, task.ID, map[string]any{"sprintId": s.ID}); code != 400 {
		t.Fatalf("patch: %d", code)
	}
	if r := c.do("POST", fmt.Sprintf("/tasks/%d/move", task.ID), map[string]any{"sprintId": s.ID}); r.StatusCode != 400 {
		t.Fatalf("move: %d", r.StatusCode)
	}
	if r := c.do("POST", fmt.Sprintf("/projects/%d/tasks", p.ID), map[string]any{"title": "n", "sprintId": s.ID}); r.StatusCode != 400 {
		t.Fatalf("create: %d", r.StatusCode)
	}
}

func TestCrossProjectSprintRejected(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	other := createProject(t, c, map[string]any{"key": "OTH", "name": "Other"})
	foreign := addSprint(t, c, other.ID)
	r := c.do("POST", fmt.Sprintf("/projects/%d/tasks", p.ID), map[string]any{"title": "x", "sprintId": foreign.ID})
	if e := decode[errBody](t, r); r.StatusCode != 400 || e.Error.Code != "validation" {
		t.Fatalf("create: %d %+v", r.StatusCode, e)
	}
	task := createTask(t, c, p.ID, map[string]any{"title": "t"})
	if _, code := patchTask(t, c, task.ID, map[string]any{"sprintId": foreign.ID}); code != 400 {
		t.Fatalf("patch: %d", code)
	}
	if _, code := patchTask(t, c, task.ID, map[string]any{"sprintId": 99999}); code != 400 {
		t.Fatalf("unknown sprint: %d", code)
	}
}

func TestTaskListSprintFilters(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	s1, s2 := addSprint(t, c, p.ID), addSprint(t, c, p.ID)
	createTask(t, c, p.ID, map[string]any{"title": "A", "sprintId": s1.ID})
	createTask(t, c, p.ID, map[string]any{"title": "B", "sprintId": s1.ID})
	createTask(t, c, p.ID, map[string]any{"title": "C", "sprintId": s2.ID})
	createTask(t, c, p.ID, map[string]any{"title": "D"})
	startSprint(t, c, s1.ID, map[string]any{"today": "2026-11-25"})
	for q, want := range map[string]string{
		"?sprint=active":                 "A,B",
		fmt.Sprintf("?sprint=%d", s1.ID): "A,B",
		fmt.Sprintf("?sprint=%d", s2.ID): "C",
		"?sprint=backlog":                "D",
	} {
		if got := titles(listTasks(t, c, p.ID, q)); got != want {
			t.Errorf("%s: want %q, got %q", q, want, got)
		}
	}
}

func TestReopenedTaskLeavesCompletedSprint(t *testing.T) {
	for _, via := range []string{"patch", "move"} {
		t.Run(via, func(t *testing.T) {
			c := newClient(t)
			p := newProject(t, c)
			s, ts := seedSprint(t, c, p.ID)
			if _, code := completeSprint(t, c, s.ID, map[string]any{"today": "2026-12-08", "carryOver": "backlog"}); code != 200 {
				t.Fatalf("complete: %d", code)
			}
			var got taskResp
			switch via {
			case "patch":
				r, code := patchTask(t, c, ts[0].ID, map[string]any{"status": "todo"})
				if code != 200 {
					t.Fatalf("patch: %d", code)
				}
				got = *r
			case "move":
				r := c.do("POST", fmt.Sprintf("/tasks/%d/move", ts[0].ID), map[string]any{"status": "in_progress"})
				if r.StatusCode != 200 {
					t.Fatalf("move: %d", r.StatusCode)
				}
				got = decode[taskResp](t, r)
			}
			if got.SprintID != nil || got.ClosedAt != nil {
				t.Fatalf("reopened task must return to the backlog: %+v", got)
			}
			// The completed sprint keeps only done tasks: the other done task stays.
			list := sprintList(t, c, p.ID, "?state=completed")
			if len(list) != 1 || list[0].TaskCount != 1 || list[0].DoneCount != 1 {
				t.Fatalf("completed sprint counts: %+v", list)
			}
			if other := taskDetail(t, c, ts[1].Key); other.SprintID == nil || *other.SprintID != s.ID {
				t.Fatalf("other done task must stay in the completed sprint: %+v", other)
			}
		})
	}
}

func TestReopenedTaskInActiveSprintStays(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	s, ts := seedSprint(t, c, p.ID)
	got, code := patchTask(t, c, ts[0].ID, map[string]any{"status": "todo"})
	if code != 200 || got.SprintID == nil || *got.SprintID != s.ID {
		t.Fatalf("active sprint task must stay: %d %+v", code, got)
	}
}
