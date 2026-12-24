package release

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"testing"
)

func TestReleaseChecks(t *testing.T) {
	pub, key, _ := ed25519.GenerateKey(rand.Reader)
	p := base64.StdEncoding.EncodeToString(pub)
	m := []byte(`{"version":"1.2.0","files":[{"os":"linux","arch":"amd64","kind":"binary","name":"a","sha256":"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad","size":3}]}`)
	s := Sign(key, m)
	r, err := Verify(p, m, s)
	if err != nil || r.Find("linux", "amd64", "binary").Check([]byte("abc")) != nil || r.Files[0].Check([]byte("abd")) == nil {
		t.Fatal(err)
	}
	if _, err = Verify(p, append([]byte(" "), m...), s); err == nil {
		t.Fatal("a changed list was accepted")
	}
	_, other, _ := ed25519.GenerateKey(rand.Reader)
	if _, err = Verify(p, m, Sign(other, m)); err == nil {
		t.Fatal("another key was accepted")
	}
	if _, err = Verify("", m, s); err == nil {
		t.Fatal("a build without a key accepted an update")
	}
	bad := []byte(`{"version":"1.2.0","files":[{"name":"../../etc/passwd","sha256":"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad","size":3}]}`)
	if _, err = Verify(p, bad, Sign(key, bad)); err == nil {
		t.Fatal("an unsafe file name was accepted")
	}
	for _, c := range []struct {
		a, b string
		want bool
	}{{"1.2.0", "1.1.9", true}, {"1.10.0", "1.9.0", true}, {"1.0.0", "1.0.0", false}, {"0.9.0", "1.0.0", false}, {"x", "1.0.0", false}} {
		if Newer(c.a, c.b) != c.want {
			t.Fatal(c)
		}
	}
}
