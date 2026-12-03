-- name: ListProjects :many
SELECT * FROM projects WHERE archived = 0 OR sqlc.arg(include_archived) = 1 ORDER BY created_at, id;

-- name: GetProject :one
SELECT * FROM projects WHERE id = ?;

-- name: CreateProject :one
INSERT INTO projects (key, name, icon, color, sprint_length_days, created_at)
VALUES (?, ?, ?, ?, ?, ?)
RETURNING *;

-- name: UpdateProject :one
UPDATE projects SET name = ?, icon = ?, color = ?, sprint_length_days = ?, archived = ?
WHERE id = ?
RETURNING *;

-- name: ListOpenCounts :many
SELECT project_id, CAST(COUNT(*) AS INTEGER) AS open_count
FROM tasks WHERE status <> 'done' GROUP BY project_id;

-- name: CountOpenTasks :one
SELECT CAST(COUNT(*) AS INTEGER) FROM tasks WHERE project_id = ? AND status <> 'done';
