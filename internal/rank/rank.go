// Package rank implements fractional string ranks (lexicographic order, base 62).
package rank

const (
	alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
	base     = len(alphabet)
)

// First is the rank of the first item in an empty list.
const First = "U"

func digit(s string, i int) int {
	if i >= len(s) {
		return 0
	}
	c := s[i]
	switch {
	case c >= '0' && c <= '9':
		return int(c - '0')
	case c >= 'A' && c <= 'Z':
		return int(c-'A') + 10
	default:
		return int(c-'a') + 36
	}
}

// Between returns a rank strictly between a and b. An empty string means unbounded on
// that side. When both are set, a must sort before b.
//
// Preconditions (not checked here): a and b consist only of base-62 digits and do not end in
// '0', and a < b when both are set. Every rank in the database satisfies this because ranks are
// only produced by Between itself or accepted by import after validation (api rankRe), and
// handlers reject a move whose neighbors are out of order before calling Between.
func Between(a, b string) string {
	if b == "" && a != "" {
		return after(a)
	}
	if a == "" && b != "" {
		if r, ok := before(b); ok {
			return r
		}
	}
	out := make([]byte, 0, len(a)+2)
	bounded := b != ""
	for i := 0; ; i++ {
		lo := digit(a, i)
		hi := base
		if bounded && i < len(b) {
			hi = digit(b, i)
		}
		if hi-lo > 1 {
			return string(append(out, alphabet[(lo+hi+1)/2]))
		}
		out = append(out, alphabet[lo])
		if hi > lo {
			bounded = false
		}
	}
}

// after returns a rank greater than a with slow growth under repeated appends: it increments
// the last digit of a that is below 'z' and drops everything after it (a shorter string with
// a larger digit still sorts after a). When every digit is 'z' it appends '1'.
func after(a string) string {
	for i := len(a) - 1; i >= 0; i-- {
		if d := digit(a, i); d < base-1 {
			return a[:i] + string(alphabet[d+1])
		}
	}
	return a + "1"
}

// before returns a rank less than b with slow growth under repeated prepends: it decrements
// the last digit of b that is at least 2 (keeping the result free of a trailing '0') and drops
// the rest. If no digit qualifies, it takes b's prefix up to its first nonzero digit (which
// must be 1), then "0z". ok is false when b has no nonzero digit.
func before(b string) (string, bool) {
	for i := len(b) - 1; i >= 0; i-- {
		if d := digit(b, i); d >= 2 {
			return b[:i] + string(alphabet[d-1]), true
		}
	}
	for i := 0; i < len(b); i++ {
		if digit(b, i) == 1 {
			return b[:i] + "0z", true
		}
	}
	return "", false
}
