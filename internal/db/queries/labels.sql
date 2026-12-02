-- name: ListLabels :many
SELECT * FROM labels ORDER BY name, id;

-- name: GetLabel :one
SELECT * FROM labels WHERE id = ?;

-- name: CreateLabel :one
INSERT INTO labels (name, color) VALUES (?, ?) RETURNING *;

-- name: UpdateLabel :one
UPDATE labels SET name = ?, color = ? WHERE id = ? RETURNING *;

-- name: DeleteLabel :exec
DELETE FROM labels WHERE id = ?;
