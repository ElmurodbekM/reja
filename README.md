# Reja

Reja is a small, self-hosted task tracker for one person. It ships as a single binary (or a small Docker image) with an embedded web UI and a single SQLite file for storage: one process, one database, no other services. Think of it as a calm, fast alternative to heavyweight issue trackers for your own projects.

## Screenshots

![Today view](docs/screenshots/today.png)

![Board view](docs/screenshots/board.png)

## Features

- Projects with a short key, icon and color; task keys look like `KEY-1`.
- Today view with overdue tasks, tasks due today and tasks in progress.
- Board with four fixed statuses (backlog, to do, in progress, done), drag and drop plus keyboard dragging.
- Backlog with sprints: plan, start and complete sprints, with carry-over of unfinished work.
- Task panel with Markdown description, subtasks, priority, due date and labels.
- Command palette, quick create and keyboard shortcuts.
- Light and dark themes (follows the system by default).
- English and Russian UI, chosen from the browser language.
- Export all data to JSON and import it back from Settings.
- Single user, password protected (bcrypt, 30-day session cookie).

## Install

### Binary

Download the archive for your platform from the [releases page](https://github.com/ElmurodbekM/reja/releases) (Linux, macOS and Windows; amd64 and arm64, plus Linux ARMv7), unpack it and run:

```sh
./reja --port 8080 --data ./data
```

Open http://localhost:8080.

Configuration is two options. A flag wins over the environment variable.

| Flag | Environment | Default |
| --- | --- | --- |
| `--port` | `REJA_PORT` | `8080` |
| `--data` | `REJA_DATA` | `./data` |

Reja keeps everything in `<data>/reja.db`. `GET /healthz` returns `ok` for health checks.

### Docker

```sh
docker run -d --name reja -p 8080:8080 -v reja-data:/data ghcr.io/elmurodbekm/reja
```

The image runs as a non-root user and stores data in the `/data` volume.

### Docker Compose

The repository includes a `docker-compose.yml`:

```yaml
services:
  reja:
    image: ghcr.io/elmurodbekm/reja:latest
    restart: unless-stopped
    ports:
      - "8080:8080"
    volumes:
      - reja-data:/data

volumes:
  reja-data:
```

```sh
docker compose up -d
```

## First run

Open the app in your browser. On a fresh database Reja asks you to set a password (at least 8 characters); after that you sign in with it. Then create your first project.

## Backup

All state lives in one file, `reja.db`, inside the data directory. Stop Reja and copy that file to back it up. You can also use Settings, Export to download a JSON file, and Settings, Import to restore from one (import replaces everything; your password stays the same).

## Reset the password

If you forgot the password, run the subcommand against the same data directory. It prompts for a new password twice:

```sh
./reja reset-password --data ./data
```

With Docker, run it inside the container:

```sh
docker exec -it reja /reja reset-password
```

## HTTPS with Caddy

Reja speaks plain HTTP. Put a reverse proxy in front of it for HTTPS; Reja marks the session cookie `Secure` when the proxy sends `X-Forwarded-Proto: https`, which Caddy does by default. A Caddyfile:

```
tasks.example.com {
	reverse_proxy localhost:8080
}
```

## Development

Requirements: Go and Node.js 22.

```sh
make dev            # Go server on :8080 with ./data
cd web && npm ci && npm run dev   # Vite dev server for the UI
```

Useful targets:

```sh
make build          # build the web UI, then the binary into dist/reja
make test           # go test ./...
cd web && npx vitest run      # UI unit tests
cd web && npx playwright test # end-to-end tests (chromium)
```

The UI is built into `web/dist` and embedded into the binary. `make dist` puts a placeholder page there so the Go code builds without Node.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `C` | Create a task |
| `Cmd+K` / `Ctrl+K` | Open the command palette |
| `J` / `K` | Move focus to the next / previous task |
| `Enter` | Open the focused task |
| `Esc` | Close the panel, palette or dialog |

In the task panel:

| Key | Action |
| --- | --- |
| `S` | Change status |
| `P` | Change priority |
| `D` | Set due date |
| `L` | Edit labels |

## License

Reja is licensed under the [GNU AGPL-3.0](LICENSE).
