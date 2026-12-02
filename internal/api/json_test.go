package api

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestOptionalDistinguishesAbsentNullValue(t *testing.T) {
	var v struct {
		A Optional[string] `json:"a"`
		B Optional[string] `json:"b"`
		C Optional[int]    `json:"c"`
	}
	if err := json.Unmarshal([]byte(`{"b":null,"c":5}`), &v); err != nil {
		t.Fatal(err)
	}
	if v.A.Set || !v.B.Set || !v.B.Null || !v.C.Set || v.C.Null || v.C.Value != 5 {
		t.Fatalf("got %+v", v)
	}
}

func TestReadJSONRejectsUnknownFields(t *testing.T) {
	r := httptest.NewRequest("POST", "/", strings.NewReader(`{"x":1}`))
	var dst struct{ Y int }
	if err := readJSON(r, &dst); err == nil {
		t.Fatal("expected error")
	}
}
