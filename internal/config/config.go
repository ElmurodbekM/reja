// Package config resolves runtime settings from flags and environment.
package config

import (
	"flag"
	"fmt"
	"io"
	"strconv"
)

// Config holds runtime settings.
type Config struct {
	Port    int
	DataDir string
}

// Load parses args (flags beat env) and getenv (REJA_PORT, REJA_DATA).
func Load(args []string, getenv func(string) string) (Config, error) {
	port := "8080"
	if v := getenv("REJA_PORT"); v != "" {
		port = v
	}
	data := "./data"
	if v := getenv("REJA_DATA"); v != "" {
		data = v
	}

	fs := flag.NewFlagSet("reja", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	fs.StringVar(&port, "port", port, "HTTP port")
	fs.StringVar(&data, "data", data, "data directory")
	if err := fs.Parse(args); err != nil {
		return Config{}, err
	}

	p, err := strconv.Atoi(port)
	if err != nil || p < 1 || p > 65535 {
		return Config{}, fmt.Errorf("invalid port %q: must be 1-65535", port)
	}
	return Config{Port: p, DataDir: data}, nil
}
