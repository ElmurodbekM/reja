.PHONY: dist web build test dev

# Ensure the embed target exists so `go build` works without Node.
dist:
	@test -f web/dist/index.html || { mkdir -p web/dist && cp web/placeholder.html web/dist/index.html; }

web:
	cd web && npm ci && npm run build

build: web dist
	go build -o dist/reja ./cmd/reja

test: dist
	go test ./...

dev: dist
	go run ./cmd/reja --data ./data
