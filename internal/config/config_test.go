package config

import "testing"

func env(m map[string]string) func(string) string {
	return func(k string) string { return m[k] }
}

func TestLoadDefaults(t *testing.T) {
	c, err := Load(nil, env(nil))
	if err != nil {
		t.Fatal(err)
	}
	if c != (Config{Port: 8080, DataDir: "./data"}) {
		t.Fatalf("got %+v", c)
	}
}

func TestLoadEnv(t *testing.T) {
	c, err := Load(nil, env(map[string]string{"REJA_PORT": "9000", "REJA_DATA": "/x"}))
	if err != nil {
		t.Fatal(err)
	}
	if c != (Config{Port: 9000, DataDir: "/x"}) {
		t.Fatalf("got %+v", c)
	}
}

func TestFlagsBeatEnv(t *testing.T) {
	c, err := Load([]string{"--port", "7000"}, env(map[string]string{"REJA_PORT": "9000"}))
	if err != nil {
		t.Fatal(err)
	}
	if c.Port != 7000 {
		t.Fatalf("got %+v", c)
	}
}

func TestLoadRejectsBadPort(t *testing.T) {
	for _, args := range [][]string{{"--port", "0"}, {"--port", "abc"}, {"--port", "70000"}} {
		if _, err := Load(args, env(nil)); err == nil {
			t.Errorf("expected error for %v", args)
		}
	}
	if _, err := Load(nil, env(map[string]string{"REJA_PORT": "abc"})); err == nil {
		t.Error("expected error for bad env port")
	}
}
