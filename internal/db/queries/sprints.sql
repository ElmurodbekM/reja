-- name: NextSprintNumber :one
SELECT CAST(COALESCE(MAX(number), 0) + 1 AS INTEGER) FROM sprints WHERE project_id = ?;

-- name: InsertSprint :one
INSERT INTO sprints (project_id, number, name, goal, state) VALUES (?, ?, ?, ?, 'planned')
RETURNING id;

-- name: UpdateSprint :exec
UPDATE sprints SET name = ?, goal = ?, start_date = ?, end_date = ?, state = ? WHERE id = ?;

-- name: DeleteSprint :exec
DELETE FROM sprints WHERE id = ?;

-- name: GetSprintWithCounts :one
SELECT s.id, s.project_id, s.number, s.name, s.goal, s.start_date, s.end_date, s.state,
  CAST((SELECT COUNT(*) FROM tasks t WHERE t.sprint_id = s.id) AS INTEGER) AS task_count,
  CAST((SELECT COUNT(*) FROM tasks t WHERE t.sprint_id = s.id AND t.status = 'done') AS INTEGER) AS done_count
FROM sprints s WHERE s.id = ?;

-- name: ListSprintsWithCounts :many
SELECT s.id, s.project_id, s.number, s.name, s.goal, s.start_date, s.end_date, s.state,
  CAST((SELECT COUNT(*) FROM tasks t WHERE t.sprint_id = s.id) AS INTEGER) AS task_count,
  CAST((SELECT COUNT(*) FROM tasks t WHERE t.sprint_id = s.id AND t.status = 'done') AS INTEGER) AS done_count
FROM sprints s
WHERE s.project_id = sqlc.arg(pid) AND (CAST(sqlc.arg(state) AS TEXT) = '' OR s.state = sqlc.arg(state))
ORDER BY CASE s.state WHEN 'active' THEN 0 WHEN 'planned' THEN 1 ELSE 2 END,
         CASE WHEN s.state = 'completed' THEN -s.number ELSE s.number END;

-- name: FirstPlannedSprint :one
SELECT * FROM sprints WHERE project_id = ? AND state = 'planned' ORDER BY number LIMIT 1;

-- name: HasActiveSprint :one
SELECT EXISTS(SELECT 1 FROM sprints WHERE project_id = ? AND state = 'active');

-- name: MoveOpenTasks :exec
UPDATE tasks SET sprint_id = sqlc.narg(to_sprint), updated_at = sqlc.arg(updated_at)
WHERE sprint_id = sqlc.arg(from_sprint) AND status <> 'done';

-- name: UnsetSprintTasks :exec
UPDATE tasks SET sprint_id = NULL WHERE sprint_id = ?;
