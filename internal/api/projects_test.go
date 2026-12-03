package api

import (
	"fmt"
	"strings"
	"testing"
)

type projectResp struct {
	ID               int64
	Key, Name        string
	Icon, Color      string
	SprintLengthDays int
	Archived         bool
	NextNumber       int
	OpenCount        *int
	CreatedAt        string
}

func createProject(t *testing.T, c *client, body map[string]any) projectResp {
	t.Helper()
	r := c.do("POST", "/projects", body)
	if r.StatusCode != 201 {
		t.Fatalf("create project: status %d", r.StatusCode)
	}
	return decode[projectResp](t, r)
}

func TestCreateProjectDefaults(t *testing.T) {
	c := newClient(t)
	p := createProject(t, c, map[string]any{"key": "ELM", "name": "ELMIX"})
	if p.ID == 0 || p.Key != "ELM" || p.Name != "ELMIX" || p.Icon != "folder" || p.Color != "#8b5cf6" ||
		p.SprintLengthDays != 14 || p.Archived || p.NextNumber != 1 || p.CreatedAt == "" {
		t.Fatalf("unexpected project: %+v", p)
	}
}

func TestProjectKeyValidation(t *testing.T) {
	c := newClient(t)
	for _, key := range []string{"E", "ELMIXX", "el", "E1", ""} {
		r := c.do("POST", "/projects", map[string]any{"key": key, "name": "X"})
		if r.StatusCode != 400 || decode[errBody](t, r).Error.Code != "validation" {
			t.Errorf("key %q: want 400 validation, got %d", key, r.StatusCode)
		}
	}
	for _, key := range []string{"EL", "ELMIX"} {
		createProject(t, c, map[string]any{"key": key, "name": "X"})
	}
}

func TestProjectFieldValidation(t *testing.T) {
	c := newClient(t)
	bad := []map[string]any{
		{"key": "AA", "name": "   "},
		{"key": "AA", "name": string(make([]rune, 81))},
		{"key": "AA", "name": "ok", "color": "red"},
		{"key": "AA", "name": "ok", "color": "#12345"},
	}
	for _, b := range bad {
		if r := c.do("POST", "/projects", b); r.StatusCode != 400 {
			t.Errorf("%v: want 400, got %d", b, r.StatusCode)
		}
	}
	p := createProject(t, c, map[string]any{"key": "AA", "name": "  Trim me  "})
	if p.Name != "Trim me" {
		t.Fatalf("name not trimmed: %q", p.Name)
	}
}

func TestProjectIconValidation(t *testing.T) {
	c := newClient(t)
	// Icons are lucide icon names (kebab-case), never emoji or free text.
	badIcons := []string{"", "Folder", "folder icon", "caf\u00e9", "a_b", strings.Repeat("a", 33)}
	for _, icon := range badIcons {
		r := c.do("POST", "/projects", map[string]any{"key": "AA", "name": "A", "icon": icon})
		if r.StatusCode != 400 || decode[errBody](t, r).Error.Code != "validation" {
			t.Errorf("create icon %q: want 400 validation, got %d", icon, r.StatusCode)
		}
	}
	p := createProject(t, c, map[string]any{"key": "AA", "name": "A", "icon": "gamepad-2"})
	if p.Icon != "gamepad-2" {
		t.Fatalf("icon: %q", p.Icon)
	}
	path := fmt.Sprintf("/projects/%d", p.ID)
	for _, icon := range badIcons {
		r := c.do("PATCH", path, map[string]any{"icon": icon})
		if r.StatusCode != 400 || decode[errBody](t, r).Error.Code != "validation" {
			t.Errorf("patch icon %q: want 400 validation, got %d", icon, r.StatusCode)
		}
	}
}

func TestProjectKeyUnique(t *testing.T) {
	c := newClient(t)
	createProject(t, c, map[string]any{"key": "ELM", "name": "A"})
	r := c.do("POST", "/projects", map[string]any{"key": "ELM", "name": "B"})
	if r.StatusCode != 409 || decode[errBody](t, r).Error.Code != "conflict" {
		t.Fatalf("want 409 conflict, got %d", r.StatusCode)
	}
}

func TestProjectKeyImmutable(t *testing.T) {
	c := newClient(t)
	p := createProject(t, c, map[string]any{"key": "ELM", "name": "A"})
	r := c.do("PATCH", fmt.Sprintf("/projects/%d", p.ID), map[string]any{"key": "NEW"})
	if r.StatusCode != 400 {
		t.Fatalf("want 400, got %d", r.StatusCode)
	}
}

func TestProjectPatch(t *testing.T) {
	c := newClient(t)
	p := createProject(t, c, map[string]any{"key": "ELM", "name": "A"})
	path := fmt.Sprintf("/projects/%d", p.ID)
	r := c.do("PATCH", path, map[string]any{"name": "B", "icon": "rocket", "color": "#00ff00", "sprintLengthDays": 7})
	if r.StatusCode != 200 {
		t.Fatalf("patch: %d", r.StatusCode)
	}
	got := decode[projectResp](t, r)
	if got.Name != "B" || got.Icon != "rocket" || got.Color != "#00ff00" || got.SprintLengthDays != 7 || got.Key != "ELM" {
		t.Fatalf("unexpected: %+v", got)
	}
	if r := c.do("PATCH", "/projects/9999", map[string]any{"name": "x"}); r.StatusCode != 404 {
		t.Fatalf("unknown id: want 404, got %d", r.StatusCode)
	}
	if r := c.do("PATCH", "/projects/abc", map[string]any{"name": "x"}); r.StatusCode != 404 {
		t.Fatalf("bad id: want 404, got %d", r.StatusCode)
	}
}

func TestArchiveHidesProject(t *testing.T) {
	c := newClient(t)
	a := createProject(t, c, map[string]any{"key": "AA", "name": "A"})
	createProject(t, c, map[string]any{"key": "BB", "name": "B"})
	r := c.do("PATCH", fmt.Sprintf("/projects/%d", a.ID), map[string]any{"archived": true})
	if r.StatusCode != 200 || !decode[projectResp](t, r).Archived {
		t.Fatalf("archive failed: %d", r.StatusCode)
	}
	list := decode[[]projectResp](t, c.do("GET", "/projects", nil))
	if len(list) != 1 || list[0].Key != "BB" {
		t.Fatalf("default list: %+v", list)
	}
	list = decode[[]projectResp](t, c.do("GET", "/projects?archived=true", nil))
	if len(list) != 2 || list[0].Key != "AA" {
		t.Fatalf("archived list: %+v", list)
	}
}

func TestSprintLengthRange(t *testing.T) {
	c := newClient(t)
	for _, n := range []int{0, 366, -1} {
		if r := c.do("POST", "/projects", map[string]any{"key": "AA", "name": "A", "sprintLengthDays": n}); r.StatusCode != 400 {
			t.Errorf("create %d: want 400, got %d", n, r.StatusCode)
		}
	}
	p := createProject(t, c, map[string]any{"key": "AA", "name": "A", "sprintLengthDays": 1})
	path := fmt.Sprintf("/projects/%d", p.ID)
	for _, n := range []int{0, 366} {
		if r := c.do("PATCH", path, map[string]any{"sprintLengthDays": n}); r.StatusCode != 400 {
			t.Errorf("patch %d: want 400, got %d", n, r.StatusCode)
		}
	}
	if r := c.do("PATCH", path, map[string]any{"sprintLengthDays": 365}); r.StatusCode != 200 {
		t.Errorf("patch 365: got %d", r.StatusCode)
	}
}

func TestProjectsRequireSession(t *testing.T) {
	c := newAnonClient(t)
	if r := c.do("GET", "/projects", nil); r.StatusCode != 401 {
		t.Fatalf("want 401, got %d", r.StatusCode)
	}
}

func TestProjectOpenCount(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	if p.OpenCount == nil || *p.OpenCount != 0 {
		t.Fatalf("create: openCount %v", p.OpenCount)
	}
	createTask(t, c, p.ID, map[string]any{"title": "a"})
	createTask(t, c, p.ID, map[string]any{"title": "b", "status": "in_progress"})
	createTask(t, c, p.ID, map[string]any{"title": "c", "status": "done"})
	other := createProject(t, c, map[string]any{"key": "OTH", "name": "Other"})
	createTask(t, c, other.ID, map[string]any{"title": "x"})
	r := c.do("GET", "/projects", nil)
	list := decode[[]projectResp](t, r)
	counts := map[string]int{}
	for _, x := range list {
		if x.OpenCount == nil {
			t.Fatalf("list: openCount missing for %s", x.Key)
		}
		counts[x.Key] = *x.OpenCount
	}
	if counts["ELM"] != 2 || counts["OTH"] != 1 {
		t.Fatalf("list counts: %v", counts)
	}
	r = c.do("PATCH", fmt.Sprintf("/projects/%d", p.ID), map[string]any{"name": "Renamed"})
	if got := decode[projectResp](t, r); got.OpenCount == nil || *got.OpenCount != 2 {
		t.Fatalf("patch: openCount %v", got.OpenCount)
	}
}
