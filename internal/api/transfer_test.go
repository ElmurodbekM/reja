package api

import (
	"fmt"
	"reflect"
	"testing"
)

// exportOf returns the export document with the volatile exportedAt removed.
func exportOf(t *testing.T, c *client) map[string]any {
	t.Helper()
	r := c.do("GET", "/export", nil)
	if r.StatusCode != 200 {
		t.Fatalf("export: status %d", r.StatusCode)
	}
	doc := decode[map[string]any](t, r)
	if doc["exportedAt"] == "" || doc["exportedAt"] == nil {
		t.Fatal("exportedAt missing")
	}
	delete(doc, "exportedAt")
	return doc
}

// seed builds a varied data set: two projects, labels, an active sprint, done/dated tasks, subtasks.
func seed(t *testing.T, c *client) projectResp {
	t.Helper()
	p := createProject(t, c, map[string]any{"key": "ELM", "name": "ELMIX", "color": "#336699", "icon": "rocket", "sprintLengthDays": 7})
	createProject(t, c, map[string]any{"key": "OPS", "name": "Operations"})
	bug := createLabel(t, c, "bug")
	ui := createLabel(t, c, "ui")
	sp := addSprint(t, c, p.ID)
	if _, code := startSprint(t, c, sp.ID, map[string]any{"today": "2026-01-05"}); code != 200 {
		t.Fatalf("start sprint: %d", code)
	}
	a := createTask(t, c, p.ID, map[string]any{"title": "alpha zebra", "priority": 3, "dueDate": "2026-02-01", "labelIds": []int64{bug.ID, ui.ID}, "sprintId": sp.ID})
	b := createTask(t, c, p.ID, map[string]any{"title": "beta", "description": "has Ünïcode text"})
	createTask(t, c, p.ID, map[string]any{"title": "gamma"})
	if _, code := patchTask(t, c, b.ID, map[string]any{"status": "done"}); code != 200 {
		t.Fatalf("patch: %d", code)
	}
	addSubtask(t, c, a.ID, "one")
	st := addSubtask(t, c, a.ID, "two")
	if r := c.do("PATCH", fmt.Sprintf("/subtasks/%d", st.ID), map[string]any{"done": true}); r.StatusCode != 200 {
		t.Fatalf("patch subtask: %d", r.StatusCode)
	}
	return p
}

func TestExportImportRoundTrip(t *testing.T) {
	a := newClient(t)
	seed(t, a)
	docA := exportOf(t, a)
	if docA["version"] != float64(1) {
		t.Fatalf("version = %v", docA["version"])
	}

	b := newClient(t)
	if r := b.do("POST", "/import", docA); r.StatusCode != 204 {
		t.Fatalf("import: status %d", r.StatusCode)
	}
	if docB := exportOf(t, b); !reflect.DeepEqual(docA, docB) {
		t.Fatalf("round trip differs:\nA: %v\nB: %v", docA, docB)
	}
	if got := search(t, b, "zebra"); len(got) != 1 || got[0].Title != "alpha zebra" {
		t.Fatalf("search after import = %+v", got)
	}
	// Importing again over existing data (full replace) is also stable.
	if r := b.do("POST", "/import", docA); r.StatusCode != 204 {
		t.Fatalf("re-import: status %d", r.StatusCode)
	}
	if docB := exportOf(t, b); !reflect.DeepEqual(docA, docB) {
		t.Fatal("re-import differs")
	}
}

func TestImportRollbackOnBadFile(t *testing.T) {
	b := newClient(t)
	seed(t, b)
	before := exportOf(t, b)
	bad := map[string]any{"version": 1, "projects": []any{}, "labels": []any{}, "sprints": []any{}, "subtasks": []any{}, "tasks": []map[string]any{{
		"id": 1, "projectId": 999, "number": 1, "title": "x", "status": "todo", "priority": 0,
		"rank": "a", "createdAt": "2026-01-01T00:00:00Z", "updatedAt": "2026-01-01T00:00:00Z",
	}}}
	r := b.do("POST", "/import", bad)
	if r.StatusCode != 400 {
		t.Fatalf("status %d", r.StatusCode)
	}
	if e := decode[errBody](t, r); e.Error.Code != "validation" {
		t.Fatalf("code %q", e.Error.Code)
	}
	if !reflect.DeepEqual(before, exportOf(t, b)) {
		t.Fatal("data changed after failed import")
	}
}

func TestImportRejectsInvalidValues(t *testing.T) {
	b := newClient(t)
	seed(t, b)
	before := exportOf(t, b)
	for name, mutate := range map[string]func(d map[string]any){
		"status":   func(d map[string]any) { d["tasks"].([]any)[0].(map[string]any)["status"] = "weird" },
		"priority": func(d map[string]any) { d["tasks"].([]any)[0].(map[string]any)["priority"] = 9 },
		"dueDate":  func(d map[string]any) { d["tasks"].([]any)[0].(map[string]any)["dueDate"] = "tomorrow" },
		"sprint":   func(d map[string]any) { d["sprints"].([]any)[0].(map[string]any)["state"] = "bogus" },
		"label":    func(d map[string]any) { d["tasks"].([]any)[0].(map[string]any)["labelIds"] = []int{12345} },
		"icon":     func(d map[string]any) { d["projects"].([]any)[0].(map[string]any)["icon"] = "caf\u00e9" },
	} {
		doc := exportOf(t, b)
		mutate(doc)
		r := b.do("POST", "/import", doc)
		if r.StatusCode != 400 {
			t.Errorf("%s: status %d", name, r.StatusCode)
		} else if e := decode[errBody](t, r); e.Error.Code != "validation" {
			t.Errorf("%s: code %q", name, e.Error.Code)
		}
	}
	if !reflect.DeepEqual(before, exportOf(t, b)) {
		t.Fatal("data changed after rejected imports")
	}
}

func TestImportRejectsUnknownVersion(t *testing.T) {
	b := newClient(t)
	seed(t, b)
	before := exportOf(t, b)
	r := b.do("POST", "/import", map[string]any{"version": 2})
	if r.StatusCode != 400 {
		t.Fatalf("status %d", r.StatusCode)
	}
	if e := decode[errBody](t, r); e.Error.Code != "validation" {
		t.Fatalf("code %q", e.Error.Code)
	}
	if !reflect.DeepEqual(before, exportOf(t, b)) {
		t.Fatal("data changed")
	}
}

func TestImportKeepsPasswordAndSession(t *testing.T) {
	a := newClient(t)
	seed(t, a)
	doc := exportOf(t, a)
	b := newClient(t)
	if r := b.do("POST", "/import", doc); r.StatusCode != 204 {
		t.Fatalf("import: %d", r.StatusCode)
	}
	if r := b.do("GET", "/projects", nil); r.StatusCode != 200 {
		t.Fatalf("session lost: %d", r.StatusCode)
	}
	other := b.second()
	if r := other.do("POST", "/auth/login", map[string]string{"password": testPassword}); r.StatusCode != 204 {
		t.Fatalf("password lost: %d", r.StatusCode)
	}
}

func TestImportedNumbersNotReused(t *testing.T) {
	a := newClient(t)
	p := seed(t, a)
	// Delete the newest task so nextNumber is ahead of max(number).
	tasks := listTasks(t, a, p.ID, "")
	var last taskResp
	for _, tk := range tasks {
		if tk.Number > last.Number {
			last = tk
		}
	}
	if r := a.do("DELETE", fmt.Sprintf("/tasks/%d", last.ID), nil); r.StatusCode != 204 {
		t.Fatalf("delete: %d", r.StatusCode)
	}
	doc := exportOf(t, a)
	b := newClient(t)
	if r := b.do("POST", "/import", doc); r.StatusCode != 204 {
		t.Fatalf("import: %d", r.StatusCode)
	}
	got := createTask(t, b, p.ID, map[string]any{"title": "fresh"})
	if got.Number != last.Number+1 {
		t.Fatalf("number = %d, want %d", got.Number, last.Number+1)
	}
}

func TestImportAcceptsLargeBody(t *testing.T) {
	a := newClient(t)
	seed(t, a)
	doc := exportOf(t, a)
	big := make([]byte, 2<<20)
	for i := range big {
		big[i] = 'x'
	}
	doc["tasks"].([]any)[0].(map[string]any)["description"] = string(big)
	if r := a.do("POST", "/import", doc); r.StatusCode != 204 {
		t.Fatalf("large import: %d", r.StatusCode)
	}
}

func TestTransferRequiresSession(t *testing.T) {
	c := newAnonClient(t)
	if r := c.do("GET", "/export", nil); r.StatusCode != 401 {
		t.Fatalf("export: %d", r.StatusCode)
	}
	if r := c.do("POST", "/import", map[string]any{"version": 1}); r.StatusCode != 401 {
		t.Fatalf("import: %d", r.StatusCode)
	}
}

func TestImportRejectsIncompleteDocument(t *testing.T) {
	b := newClient(t)
	seed(t, b)
	before := exportOf(t, b)
	for name, doc := range map[string]map[string]any{
		"only version":    {"version": 1},
		"unknown key":     {"version": 1, "foo": 1},
		"missing subtask": {"version": 1, "projects": []any{}, "labels": []any{}, "sprints": []any{}, "tasks": []any{}},
		"unknown + full":  {"version": 1, "projects": []any{}, "labels": []any{}, "sprints": []any{}, "tasks": []any{}, "subtasks": []any{}, "foo": 1},
	} {
		r := b.do("POST", "/import", doc)
		if r.StatusCode != 400 {
			t.Errorf("%s: status %d", name, r.StatusCode)
		} else if e := decode[errBody](t, r); e.Error.Code != "validation" {
			t.Errorf("%s: code %q", name, e.Error.Code)
		}
	}
	if !reflect.DeepEqual(before, exportOf(t, b)) {
		t.Fatal("data changed after rejected imports")
	}
	// Explicitly empty arrays are a valid (empty) backup.
	empty := map[string]any{"version": 1, "projects": []any{}, "labels": []any{}, "sprints": []any{}, "tasks": []any{}, "subtasks": []any{}}
	if r := b.do("POST", "/import", empty); r.StatusCode != 204 {
		t.Fatalf("empty import: %d", r.StatusCode)
	}
}

func TestImportRejectsInvalidRank(t *testing.T) {
	b := newClient(t)
	seed(t, b)
	before := exportOf(t, b)
	for _, bad := range []string{"a~", "A0", "0", "a b"} {
		doc := exportOf(t, b)
		doc["tasks"].([]any)[0].(map[string]any)["rank"] = bad
		r := b.do("POST", "/import", doc)
		if r.StatusCode != 400 {
			t.Errorf("rank %q: status %d", bad, r.StatusCode)
		} else if e := decode[errBody](t, r); e.Error.Code != "validation" {
			t.Errorf("rank %q: code %q", bad, e.Error.Code)
		}
	}
	if !reflect.DeepEqual(before, exportOf(t, b)) {
		t.Fatal("data changed after rejected imports")
	}
}

func TestExportOmitsOpenCount(t *testing.T) {
	b := newClient(t)
	seed(t, b)
	doc := exportOf(t, b)
	if _, ok := doc["projects"].([]any)[0].(map[string]any)["openCount"]; ok {
		t.Fatal("openCount is derived and must not be exported")
	}
	if r := b.do("POST", "/import", doc); r.StatusCode != 204 {
		t.Fatalf("re-import: %d", r.StatusCode)
	}
}
