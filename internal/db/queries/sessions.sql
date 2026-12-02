-- name: CreateSession :exec
INSERT INTO sessions (token_hash, expires_at) VALUES (?, ?);

-- name: GetSession :one
SELECT token_hash, expires_at FROM sessions WHERE token_hash = ?;

-- name: DeleteSession :exec
DELETE FROM sessions WHERE token_hash = ?;

-- name: DeleteAllSessions :exec
DELETE FROM sessions;

-- name: DeleteExpiredSessions :exec
DELETE FROM sessions WHERE expires_at < ?;

-- name: DeleteSessionsExcept :exec
DELETE FROM sessions WHERE token_hash <> ?;
