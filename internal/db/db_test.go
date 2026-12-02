package db

import (
	"database/sql"
	"testing"
)

func mustMemory(t *testing.T) *sql.DB {
	t.Helper()
	d, err := OpenMemory()
	if err != nil {
		t.Fatalf("OpenMemory: %v", err)
	}
	t.Cleanup(func() { d.Close() })
	return d
}

func TestMigrateCreatesTables(t *testing.T) {
	d := mustMemory(t)
	for _, name := range []string{
		"settings", "sessions", "projects", "labels", "sprints", "tasks",
		"task_labels", "subtasks", "tasks_fts", "schema_migrations",
	} {
		var got string
		err := d.QueryRow(`SELECT name FROM sqlite_master WHERE name = ?`, name).Scan(&got)
		if err != nil {
			t.Errorf("table %s missing: %v", name, err)
		}
	}
}

func TestMigrateIsIdempotent(t *testing.T) {
	d := mustMemory(t)
	if err := Migrate(d); err != nil {
		t.Fatalf("second Migrate: %v", err)
	}
	rows, err := d.Query(`SELECT version, COUNT(*) FROM schema_migrations GROUP BY version`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	n := 0
	for rows.Next() {
		var v, c int
		if err := rows.Scan(&v, &c); err != nil {
			t.Fatal(err)
		}
		if c != 1 {
			t.Errorf("version %d recorded %d times", v, c)
		}
		n++
	}
	if n == 0 {
		t.Error("no migrations recorded")
	}
}

func TestForeignKeysOn(t *testing.T) {
	d := mustMemory(t)
	var fk int
	if err := d.QueryRow(`PRAGMA foreign_keys`).Scan(&fk); err != nil {
		t.Fatal(err)
	}
	if fk != 1 {
		t.Errorf("foreign_keys = %d, want 1", fk)
	}
}

func TestOneActiveSprintPerProject(t *testing.T) {
	d := mustMemory(t)
	if _, err := d.Exec(`INSERT INTO projects(key,name,created_at) VALUES('AB','A','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	ins := `INSERT INTO sprints(project_id, number, state) VALUES(1, ?, 'active')`
	if _, err := d.Exec(ins, 1); err != nil {
		t.Fatal(err)
	}
	if _, err := d.Exec(ins, 2); err == nil {
		t.Error("second active sprint was accepted")
	}
}

func TestFTSSearch(t *testing.T) {
	d := mustMemory(t)
	if _, err := d.Exec(`INSERT INTO projects(key,name,created_at) VALUES('AB','A','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	if _, err := d.Exec(`INSERT INTO tasks(project_id,number,title,description,rank,created_at,updated_at)
		VALUES(1,1,'Fix login bug','Привет мир','a','t','t')`); err != nil {
		t.Fatal(err)
	}
	match := func(q string) int {
		var n int
		if err := d.QueryRow(`SELECT COUNT(*) FROM tasks_fts WHERE tasks_fts MATCH ?`, q).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	if match("login") != 1 || match("привет") != 1 {
		t.Error("FTS insert not searchable")
	}
	if _, err := d.Exec(`UPDATE tasks SET title='Fix signup' WHERE id=1`); err != nil {
		t.Fatal(err)
	}
	if match("login") != 0 || match("signup") != 1 {
		t.Error("FTS update not reflected")
	}
	if _, err := d.Exec(`DELETE FROM tasks WHERE id=1`); err != nil {
		t.Fatal(err)
	}
	if match("signup") != 0 {
		t.Error("FTS delete not reflected")
	}
}

func TestOpenCreatesFile(t *testing.T) {
	dir := t.TempDir()
	d, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	var one int
	if err := d.QueryRow(`SELECT 1 FROM schema_migrations LIMIT 1`).Scan(&one); err != nil {
		t.Errorf("migrations not applied: %v", err)
	}
}

func TestMigrationResetsNonNameIcons(t *testing.T) {
	d := mustMemory(t)
	// Re-run 0002 over rows written as if by an older build.
	if _, err := d.Exec(`DELETE FROM schema_migrations WHERE version = 2`); err != nil {
		t.Fatal(err)
	}
	icons := map[string]string{"AA": "caf\u00e9", "BB": "", "CC": "rocket", "DD": "gamepad-2", "EE": "Folder", "FF": "a b"}
	for key, icon := range icons {
		if _, err := d.Exec(`INSERT INTO projects (key, name, icon, color, created_at) VALUES (?, 'x', ?, '#8b5cf6', '2026-12-02T00:00:00Z')`, key, icon); err != nil {
			t.Fatal(err)
		}
	}
	if err := Migrate(d); err != nil {
		t.Fatal(err)
	}
	want := map[string]string{"AA": "folder", "BB": "folder", "CC": "rocket", "DD": "gamepad-2", "EE": "folder", "FF": "folder"}
	for key, w := range want {
		var got string
		if err := d.QueryRow(`SELECT icon FROM projects WHERE key = ?`, key).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != w {
			t.Errorf("%s: icon %q, want %q", key, got, w)
		}
	}
}
