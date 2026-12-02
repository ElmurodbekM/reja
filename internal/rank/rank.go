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
func Between(a, b string) string {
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
