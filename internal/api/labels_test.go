package api

import (
	"fmt"
	"testing"
)

type labelResp struct {
	ID    int64
	Name  string
	Color string
}

func createLabel(t *testing.T, c *client, name string) labelResp {
	t.Helper()
	r := c.do("POST", "/labels", map[string]any{"name": name, "color": "#ff0000"})
	if r.StatusCode != 201 {
		t.Fatalf("create label: status %d", r.StatusCode)
	}
	return decode[labelResp](t, r)
}

func TestLabelCRUD(t *testing.T) {
	c := newClient(t)
	l := createLabel(t, c, "  Bug ")
	if l.ID == 0 || l.Name != "Bug" || l.Color != "#ff0000" {
		t.Fatalf("unexpected label: %+v", l)
	}
	createLabel(t, c, "Alpha")
	list := decode[[]labelResp](t, c.do("GET", "/labels", nil))
	if len(list) != 2 || list[0].Name != "Alpha" || list[1].Name != "Bug" {
		t.Fatalf("list: %+v", list)
	}
	r := c.do("PATCH", fmt.Sprintf("/labels/%d", l.ID), map[string]any{"name": "Defect", "color": "#00ff00"})
	if got := decode[labelResp](t, r); r.StatusCode != 200 || got.Name != "Defect" || got.Color != "#00ff00" {
		t.Fatalf("patch: %d %+v", r.StatusCode, got)
	}
	if r := c.do("PATCH", fmt.Sprintf("/labels/%d", l.ID), map[string]any{"color": "red"}); r.StatusCode != 400 {
		t.Fatalf("bad color: want 400, got %d", r.StatusCode)
	}
	if r := c.do("POST", "/labels", map[string]any{"name": "  "}); r.StatusCode != 400 {
		t.Fatalf("empty name: want 400, got %d", r.StatusCode)
	}
	if r := c.do("DELETE", fmt.Sprintf("/labels/%d", l.ID), nil); r.StatusCode != 204 {
		t.Fatalf("delete: %d", r.StatusCode)
	}
	if r := c.do("DELETE", fmt.Sprintf("/labels/%d", l.ID), nil); r.StatusCode != 404 {
		t.Fatalf("delete again: want 404, got %d", r.StatusCode)
	}
	if r := c.do("PATCH", "/labels/999", map[string]any{"name": "x"}); r.StatusCode != 404 {
		t.Fatalf("patch missing: want 404, got %d", r.StatusCode)
	}
}

func TestLabelNameUniqueCaseInsensitive(t *testing.T) {
	c := newClient(t)
	createLabel(t, c, "Bug")
	r := c.do("POST", "/labels", map[string]any{"name": "bug"})
	if r.StatusCode != 409 || decode[errBody](t, r).Error.Code != "conflict" {
		t.Fatalf("want 409 conflict, got %d", r.StatusCode)
	}
	other := createLabel(t, c, "Other")
	if r := c.do("PATCH", fmt.Sprintf("/labels/%d", other.ID), map[string]any{"name": "BUG"}); r.StatusCode != 409 {
		t.Fatalf("rename clash: want 409, got %d", r.StatusCode)
	}
}

func TestDeleteLabelDetachesFromTasks(t *testing.T) {
	c := newClient(t)
	p := createProject(t, c, map[string]any{"key": "ELM", "name": "A"})
	l := createLabel(t, c, "Bug")
	task := createTask(t, c, p.ID, map[string]any{"title": "x", "labelIds": []int64{l.ID}})
	if len(task.LabelIDs) != 1 {
		t.Fatalf("labels not attached: %+v", task.LabelIDs)
	}
	c.do("DELETE", fmt.Sprintf("/labels/%d", l.ID), nil)
	r := c.do("GET", "/tasks/ELM-1", nil)
	got := decode[taskResp](t, r)
	if r.StatusCode != 200 || got.LabelIDs == nil || len(got.LabelIDs) != 0 {
		t.Fatalf("want task kept with labelIds [], got %d %+v", r.StatusCode, got.LabelIDs)
	}
}
