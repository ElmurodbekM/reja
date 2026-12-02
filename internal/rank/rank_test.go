package rank

import "testing"

func TestBetweenUnbounded(t *testing.T) {
	if Between("", "") == "" {
		t.Fatal("empty rank")
	}
}

func TestBetweenOrders(t *testing.T) {
	for _, p := range [][2]string{{"A", "B"}, {"A", "A1"}, {"", "0001"}, {"zz", ""}} {
		got := Between(p[0], p[1])
		if got == "" || (p[0] != "" && got <= p[0]) || (p[1] != "" && got >= p[1]) {
			t.Errorf("Between(%q,%q)=%q out of order", p[0], p[1], got)
		}
	}
}

func TestManyInsertsSameGap(t *testing.T) {
	prev := "B"
	maxLen := 0
	for i := 0; i < 1000; i++ {
		got := Between("A", prev)
		if got <= "A" || got >= prev {
			t.Fatalf("insert %d: Between(A,%q)=%q out of order", i, prev, got)
		}
		if got[len(got)-1] == '0' {
			t.Fatalf("trailing zero: %q", got)
		}
		prev = got
		maxLen = max(maxLen, len(got))
	}
	if maxLen > 200 {
		t.Fatalf("max length %d > 200", maxLen)
	}
}

func TestManyAppends(t *testing.T) {
	last := Between("", "")
	maxLen := len(last)
	for i := 0; i < 1000; i++ {
		got := Between(last, "")
		if got <= last {
			t.Fatalf("append %d: %q not after %q", i, got, last)
		}
		if got[len(got)-1] == '0' {
			t.Fatalf("trailing zero: %q", got)
		}
		last = got
		maxLen = max(maxLen, len(got))
	}
	if maxLen > 20 {
		t.Fatalf("max length %d > 20", maxLen)
	}
}

func TestManyPrepends(t *testing.T) {
	first := Between("", "")
	maxLen := len(first)
	for i := 0; i < 1000; i++ {
		got := Between("", first)
		if got == "" || got >= first {
			t.Fatalf("prepend %d: %q not before %q", i, got, first)
		}
		if got[len(got)-1] == '0' {
			t.Fatalf("trailing zero: %q", got)
		}
		first = got
		maxLen = max(maxLen, len(got))
	}
	if maxLen > 20 {
		t.Fatalf("max length %d > 20", maxLen)
	}
}
