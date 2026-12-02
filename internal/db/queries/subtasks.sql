-- name: GetSubtask :one
SELECT * FROM subtasks WHERE id = ?;

-- name: NextSubtaskPosition :one
SELECT CAST(COALESCE(MAX(position) + 1, 0) AS INTEGER) FROM subtasks WHERE task_id = ?;

-- name: InsertSubtask :one
INSERT INTO subtasks (task_id, title, done, position) VALUES (?, ?, 0, ?) RETURNING *;

-- name: UpdateSubtask :one
UPDATE subtasks SET title = ?, done = ? WHERE id = ? RETURNING *;

-- name: SetSubtaskPosition :exec
UPDATE subtasks SET position = ? WHERE id = ?;

-- name: DeleteSubtask :exec
DELETE FROM subtasks WHERE id = ?;

-- name: TouchTask :exec
UPDATE tasks SET updated_at = ? WHERE id = ?;
