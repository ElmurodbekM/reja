-- name: ListTodayCandidates :many
SELECT t.* FROM tasks t JOIN projects p ON p.id = t.project_id
WHERE p.archived = 0 AND t.status <> 'done'
  AND ((t.due_date IS NOT NULL AND t.due_date <= sqlc.arg(today)) OR t.status = 'in_progress')
ORDER BY t.priority DESC, t.due_date IS NULL, t.due_date, t.rank, t.id;

-- name: ListBoardTasksNoSprint :many
SELECT * FROM tasks
WHERE project_id = sqlc.arg(pid)
  AND NOT (status = 'done' AND closed_at IS NOT NULL AND closed_at < sqlc.arg(cutoff))
ORDER BY rank, id;

-- name: ListAllTaskLabels :many
SELECT task_id, label_id FROM task_labels ORDER BY label_id;
