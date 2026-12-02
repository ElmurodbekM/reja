-- name: NextTaskNumber :one
UPDATE projects SET next_number = next_number + 1 WHERE id = ? RETURNING next_number - 1;

-- name: MaxTaskRank :one
SELECT CAST(COALESCE(MAX(rank), '') AS TEXT) FROM tasks WHERE project_id = ?;

-- name: InsertTask :one
INSERT INTO tasks (project_id, number, title, description, status, priority, due_date, sprint_id, rank, created_at, updated_at, closed_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
RETURNING *;

-- name: GetTask :one
SELECT * FROM tasks WHERE id = ?;

-- name: GetTaskByKey :one
SELECT t.* FROM tasks t JOIN projects p ON p.id = t.project_id WHERE p.key = ? AND t.number = ?;

-- name: UpdateTask :one
UPDATE tasks SET title = ?, description = ?, status = ?, priority = ?, due_date = ?, sprint_id = ?,
    rank = ?, updated_at = ?, closed_at = ?
WHERE id = ?
RETURNING *;

-- name: DeleteTask :exec
DELETE FROM tasks WHERE id = ?;

-- name: ListTasks :many
SELECT * FROM tasks
WHERE tasks.project_id = sqlc.arg(pid)
  AND (CAST(sqlc.arg(status) AS TEXT) = '' OR status = sqlc.arg(status))
  AND (CAST(sqlc.arg(priority) AS INTEGER) < 0 OR priority = sqlc.arg(priority))
  AND (CAST(sqlc.arg(label_id) AS INTEGER) = 0 OR id IN (SELECT task_id FROM task_labels WHERE label_id = sqlc.arg(label_id)))
  AND (CAST(sqlc.arg(sprint_mode) AS TEXT) = ''
       OR (sqlc.arg(sprint_mode) = 'backlog' AND sprint_id IS NULL)
       OR (sqlc.arg(sprint_mode) = 'active' AND sprint_id IN (SELECT id FROM sprints WHERE sprints.project_id = sqlc.arg(pid) AND state = 'active'))
       OR (sqlc.arg(sprint_mode) = 'id' AND sprint_id = sqlc.arg(sprint_id)))
ORDER BY rank, id;

-- name: ListProjectTaskLabels :many
SELECT tl.task_id, tl.label_id FROM task_labels tl JOIN tasks t ON t.id = tl.task_id
WHERE t.project_id = ? ORDER BY tl.label_id;

-- name: ListTaskLabelIDs :many
SELECT label_id FROM task_labels WHERE task_id = ? ORDER BY label_id;

-- name: DeleteTaskLabels :exec
DELETE FROM task_labels WHERE task_id = ?;

-- name: InsertTaskLabel :exec
INSERT INTO task_labels (task_id, label_id) VALUES (?, ?);

-- name: GetSprintByID :one
SELECT * FROM sprints WHERE id = ?;

-- name: ListSubtasks :many
SELECT * FROM subtasks WHERE task_id = ? ORDER BY position, id;
