package client

import "testing"

func TestCheckServer(t *testing.T) {
	for s, ok := range map[string]bool{"https://a.example.com": true, "https://a.example.com/": true, "http://localhost:3000": true, "http://127.0.0.1:3000": true, "http://a.example.com": false, "http://localhost.evil.example": false, "ftp://a": false, "https://u:p@a.example.com": false, "https://a.example.com/x": false, "": false} {
		if _, err := CheckServer(s); (err == nil) != ok {
			t.Errorf("%s: %v", s, err)
		}
	}
}
