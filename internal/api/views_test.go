package api

import (
	"database/sql"
	"fmt"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"

	"github.com/ElmurodbekM/reja/internal/auth"
	"github.com/ElmurodbekM/reja/internal/db"
	dbq "github.com/ElmurodbekM/reja/internal/db/sqlc"
)

type todayResp struct {
	Overdue, DueToday, InProgress []taskResp
}

type boardResp struct {
	Sprint *sprintResp
	Tasks  []taskResp
}

// newClockClient is newClient over a server whose clock is fixed at now; it also returns the
// raw database for arranging rows the API cannot produce.
func newClockClient(t *testing.T, now time.Time) (*client, *sql.DB) {
	t.Helper()
	d, err := db.OpenMemory()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { d.Close() })
	q := dbq.New(d)
	srv := httptest.NewServer(NewRouter(Deps{DB: d, Q: q, Auth: &auth.Service{Q: q}, Now: func() time.Time { return now }}))
	t.Cleanup(srv.Close)
	c := clientFor(t, srv)
	if r := c.do("POST", "/auth/setup", map[string]string{"password": testPassword}); r.StatusCode != 204 {
		t.Fatalf("setup: status %d", r.StatusCode)
	}
	return c, d
}

func getToday(t *testing.T, c *client, date string) todayResp {
	t.Helper()
	r := c.do("GET", "/today?date="+date, nil)
	if r.StatusCode != 200 {
		t.Fatalf("today: status %d", r.StatusCode)
	}
	return decode[todayResp](t, r)
}

func search(t *testing.T, c *client, q string) []taskResp {
	t.Helper()
	r := c.do("GET", "/search?q="+url.QueryEscape(q), nil)
	if r.StatusCode != 200 {
		t.Fatalf("search %q: status %d", q, r.StatusCode)
	}
	return decode[[]taskResp](t, r)
}

func TestTodayGroups(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	createTask(t, c, p.ID, map[string]any{"title": "late", "dueDate": "2026-12-01"})
	createTask(t, c, p.ID, map[string]any{"title": "now", "dueDate": "2026-12-02"})
	createTask(t, c, p.ID, map[string]any{"title": "doing", "status": "in_progress"})
	// overdue and in progress: only in the first group
	createTask(t, c, p.ID, map[string]any{"title": "both", "dueDate": "2026-11-30", "status": "in_progress"})
	createTask(t, c, p.ID, map[string]any{"title": "future", "dueDate": "2026-12-09"})
	createTask(t, c, p.ID, map[string]any{"title": "plain"})
	got := getToday(t, c, "2026-12-02")
	if titles(got.Overdue) != "both,late" || titles(got.DueToday) != "now" || titles(got.InProgress) != "doing" {
		t.Fatalf("groups: overdue=%q today=%q doing=%q", titles(got.Overdue), titles(got.DueToday), titles(got.InProgress))
	}
}

func TestTodaySortsByPriorityThenDue(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	createTask(t, c, p.ID, map[string]any{"title": "low-old", "dueDate": "2026-11-01", "priority": 1})
	createTask(t, c, p.ID, map[string]any{"title": "high-new", "dueDate": "2026-11-20", "priority": 3})
	createTask(t, c, p.ID, map[string]any{"title": "high-old", "dueDate": "2026-11-10", "priority": 3})
	got := getToday(t, c, "2026-12-02")
	if titles(got.Overdue) != "high-old,high-new,low-old" {
		t.Fatalf("order: %q", titles(got.Overdue))
	}
	if got.DueToday == nil || got.InProgress == nil {
		t.Fatal("empty groups must be [] not null")
	}
}

func TestTodayUsesClientDate(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	createTask(t, c, p.ID, map[string]any{"title": "tomorrow", "dueDate": "2026-12-03"})
	if got := getToday(t, c, "2026-12-03"); titles(got.DueToday) != "tomorrow" {
		t.Fatalf("12-03: %+v", got)
	}
	got := getToday(t, c, "2026-12-02")
	if len(got.Overdue)+len(got.DueToday)+len(got.InProgress) != 0 {
		t.Fatalf("12-02 should be empty: %+v", got)
	}
}

func TestTodayValidatesDate(t *testing.T) {
	c := newClient(t)
	for _, q := range []string{"", "?date=", "?date=nope", "?date=2026-13-01"} {
		if r := c.do("GET", "/today"+q, nil); r.StatusCode != 400 {
			t.Fatalf("%q: status %d", q, r.StatusCode)
		}
	}
}

func TestTodayExcludesArchivedAndDone(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	other := createProject(t, c, map[string]any{"key": "OLD", "name": "Old"})
	createTask(t, c, p.ID, map[string]any{"title": "finished", "dueDate": "2026-12-01", "status": "done"})
	createTask(t, c, other.ID, map[string]any{"title": "hidden", "dueDate": "2026-12-01"})
	createTask(t, c, p.ID, map[string]any{"title": "visible", "dueDate": "2026-12-01"})
	if r := c.do("PATCH", fmt.Sprintf("/projects/%d", other.ID), map[string]any{"archived": true}); r.StatusCode != 200 {
		t.Fatalf("archive: %d", r.StatusCode)
	}
	if got := getToday(t, c, "2026-12-02"); titles(got.Overdue) != "visible" {
		t.Fatalf("overdue: %q", titles(got.Overdue))
	}
}

func TestBoardWithActiveSprint(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	sp := addSprint(t, c, p.ID)
	createTask(t, c, p.ID, map[string]any{"title": "outside"})
	a := createTask(t, c, p.ID, map[string]any{"title": "a", "sprintId": sp.ID})
	b := createTask(t, c, p.ID, map[string]any{"title": "b", "sprintId": sp.ID, "status": "done"})
	if _, code := startSprint(t, c, sp.ID, map[string]any{"today": "2026-12-02"}); code != 200 {
		t.Fatalf("start: %d", code)
	}
	r := c.do("GET", fmt.Sprintf("/projects/%d/board", p.ID), nil)
	if r.StatusCode != 200 {
		t.Fatalf("board: %d", r.StatusCode)
	}
	got := decode[boardResp](t, r)
	if got.Sprint == nil || got.Sprint.ID != sp.ID || got.Sprint.State != "active" || got.Sprint.TaskCount != 2 || got.Sprint.DoneCount != 1 {
		t.Fatalf("sprint: %+v", got.Sprint)
	}
	if len(got.Tasks) != 2 || got.Tasks[0].ID != a.ID || got.Tasks[1].ID != b.ID {
		t.Fatalf("tasks: %q", titles(got.Tasks))
	}
}

func TestBoardWithoutSprintHidesOldDone(t *testing.T) {
	now := time.Date(2026, 12, 2, 12, 0, 0, 0, time.UTC)
	c, d := newClockClient(t, now)
	p := newProject(t, c)
	createTask(t, c, p.ID, map[string]any{"title": "open"})
	old := createTask(t, c, p.ID, map[string]any{"title": "old", "status": "done"})
	recent := createTask(t, c, p.ID, map[string]any{"title": "recent", "status": "done"})
	setClosed := func(id int64, ago time.Duration) {
		if _, err := d.Exec("UPDATE tasks SET closed_at = ? WHERE id = ?", now.Add(-ago).Format(time.RFC3339), id); err != nil {
			t.Fatal(err)
		}
	}
	setClosed(old.ID, 15*24*time.Hour)
	setClosed(recent.ID, 13*24*time.Hour)
	r := c.do("GET", fmt.Sprintf("/projects/%d/board", p.ID), nil)
	got := decode[boardResp](t, r)
	if got.Sprint != nil || titles(got.Tasks) != "open,recent" {
		t.Fatalf("sprint=%v tasks=%q", got.Sprint, titles(got.Tasks))
	}
	if r := c.do("GET", "/projects/999/board", nil); r.StatusCode != 404 {
		t.Fatalf("unknown project: %d", r.StatusCode)
	}
}

func TestSearchByKey(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	createTask(t, c, p.ID, map[string]any{"title": "first"})
	second := createTask(t, c, p.ID, map[string]any{"title": "second"})
	createTask(t, c, p.ID, map[string]any{"title": "mentions elm-2 inline"})
	got := search(t, c, "elm-2")
	// the key match comes first; full-text hits follow
	if len(got) != 2 || got[0].ID != second.ID || got[1].Title != "mentions elm-2 inline" {
		t.Fatalf("by key: %q", titles(got))
	}
	if got := search(t, c, "ELM-99"); len(got) != 0 {
		t.Fatalf("missing key: %q", titles(got))
	}
}

func TestSearchTextAndLimits(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	for i := 0; i < 25; i++ {
		createTask(t, c, p.ID, map[string]any{"title": fmt.Sprintf("widget %d", i)})
	}
	createTask(t, c, p.ID, map[string]any{"title": "other", "description": "has gadget inside"})
	if got := search(t, c, "wid"); len(got) != 20 {
		t.Fatalf("limit: %d", len(got))
	}
	if got := search(t, c, "gadget"); titles(got) != "other" {
		t.Fatalf("description: %q", titles(got))
	}
	if got := search(t, c, "   "); got == nil || len(got) != 0 {
		t.Fatalf("blank: %#v", got)
	}
}

func TestSearchExcludesArchivedProject(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	createTask(t, c, p.ID, map[string]any{"title": "needle"})
	c.do("PATCH", fmt.Sprintf("/projects/%d", p.ID), map[string]any{"archived": true})
	if got := search(t, c, "needle"); len(got) != 0 {
		t.Fatalf("archived: %q", titles(got))
	}
	if got := search(t, c, "ELM-1"); len(got) != 0 {
		t.Fatalf("archived by key: %q", titles(got))
	}
}

func TestSearchCyrillicPrefix(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	want := createTask(t, c, p.ID, map[string]any{"title": "Починить авторизацию"})
	for _, q := range []string{"авториз", "АВТОРИЗ"} {
		got := search(t, c, q)
		if len(got) != 1 || got[0].ID != want.ID {
			t.Fatalf("q=%q: %q", q, titles(got))
		}
	}
}

func TestSearchSpecialCharsSafe(t *testing.T) {
	c := newClient(t)
	p := newProject(t, c)
	createTask(t, c, p.ID, map[string]any{"title": "and or"})
	for _, q := range []string{`AND OR "*`, `"`, `a"b`, `NEAR(`, `title:x`, `-`, `*`} {
		r := c.do("GET", "/search?q="+url.QueryEscape(q), nil)
		if r.StatusCode != 200 {
			t.Fatalf("q=%q: status %d", q, r.StatusCode)
		}
	}
}
