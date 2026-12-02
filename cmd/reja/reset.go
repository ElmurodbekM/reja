package main

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/ElmurodbekM/reja/internal/auth"
	"github.com/ElmurodbekM/reja/internal/config"
	"github.com/ElmurodbekM/reja/internal/db"
	dbq "github.com/ElmurodbekM/reja/internal/db/sqlc"
	"golang.org/x/term"
)

// resetPassword implements `reja reset-password [--data DIR]`.
func resetPassword(args []string, stdin *os.File, stdout io.Writer) error {
	cfg, err := config.Load(args, os.Getenv)
	if err != nil {
		return err
	}
	pw, err := readPasswordTwice(stdin, stdout)
	if err != nil {
		return err
	}
	d, err := db.Open(cfg.DataDir)
	if err != nil {
		return err
	}
	defer d.Close()
	svc := &auth.Service{Q: dbq.New(d)}
	ctx := context.Background()
	if err := svc.SetPassword(ctx, pw); err != nil {
		if errors.Is(err, auth.ErrWeakPassword) || errors.Is(err, auth.ErrPasswordTooLong) {
			return fmt.Errorf("invalid password: %w", err)
		}
		return err
	}
	if err := svc.DropSessions(ctx, ""); err != nil {
		return err
	}
	fmt.Fprintln(stdout, "Password updated. All sessions signed out.")
	return nil
}

func readPasswordTwice(in *os.File, out io.Writer) (string, error) {
	fd := int(in.Fd())
	if term.IsTerminal(fd) {
		read := func(prompt string) (string, error) {
			fmt.Fprint(out, prompt)
			b, err := term.ReadPassword(fd)
			fmt.Fprintln(out)
			return string(b), err
		}
		a, err := read("New password: ")
		if err != nil {
			return "", err
		}
		b, err := read("Repeat password: ")
		if err != nil {
			return "", err
		}
		return checkMatch(a, b)
	}
	// Not a TTY (pipes, scripts): read two plain lines.
	br := bufio.NewReader(in)
	line := func() (string, error) {
		s, err := br.ReadString('\n')
		if err != nil && !(errors.Is(err, io.EOF) && s != "") {
			return "", errors.New("expected the password twice on stdin")
		}
		return strings.TrimRight(s, "\r\n"), nil
	}
	a, err := line()
	if err != nil {
		return "", err
	}
	b, err := line()
	if err != nil {
		return "", err
	}
	return checkMatch(a, b)
}

func checkMatch(a, b string) (string, error) {
	if a != b {
		return "", errors.New("passwords do not match")
	}
	return a, nil
}
