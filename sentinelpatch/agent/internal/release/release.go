// Package release checks signed agent releases. The public key is built into the agent; the private key is held offline and never on the server.
package release

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// PublicKey is set when the agent is built: -ldflags "-X .../internal/release.PublicKey=..."
var PublicKey = ""

type File struct {
	OS     string `json:"os"`
	Arch   string `json:"arch"`
	Kind   string `json:"kind"`
	Name   string `json:"name"`
	SHA256 string `json:"sha256"`
	Size   int64  `json:"size"`
}
type Manifest struct {
	Version     string    `json:"version"`
	PublishedAt time.Time `json:"publishedAt"`
	Files       []File    `json:"files"`
}

const context = "sentinelpatch-release-v1\n"

func Sign(key ed25519.PrivateKey, manifest []byte) string {
	return base64.StdEncoding.EncodeToString(ed25519.Sign(key, append([]byte(context), manifest...)))
}

var fileName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$`)

func Verify(publicKey string, manifest []byte, signature string) (*Manifest, error) {
	k, err := base64.StdEncoding.DecodeString(publicKey)
	if err != nil || len(k) != ed25519.PublicKeySize {
		return nil, errors.New("this build has no release key, so it cannot update itself")
	}
	s, err := base64.StdEncoding.DecodeString(strings.TrimSpace(signature))
	if err != nil || !ed25519.Verify(k, append([]byte(context), manifest...), s) {
		return nil, errors.New("the release signature is not valid")
	}
	m := &Manifest{}
	if err = json.Unmarshal(manifest, m); err != nil {
		return nil, err
	}
	for _, f := range m.Files {
		if !fileName.MatchString(f.Name) || len(f.SHA256) != 64 || f.Size <= 0 || f.Size > 200<<20 {
			return nil, errors.New("the release list is not valid")
		}
	}
	return m, nil
}
func (m *Manifest) Find(os, arch, kind string) *File {
	for i := range m.Files {
		if f := &m.Files[i]; f.OS == os && f.Arch == arch && f.Kind == kind {
			return f
		}
	}
	return nil
}
func (f *File) Check(b []byte) error {
	h := sha256.Sum256(b)
	if int64(len(b)) != f.Size || !strings.EqualFold(hex.EncodeToString(h[:]), f.SHA256) {
		return errors.New("the download does not match the signed release")
	}
	return nil
}

// Newer reports whether a is a later version than b. An older signed release is never installed.
func Newer(a, b string) bool {
	p := func(s string) (o [3]int, ok bool) {
		f := strings.Split(strings.TrimPrefix(s, "v"), ".")
		if len(f) != 3 {
			return o, false
		}
		for i := range f {
			n, err := strconv.Atoi(f[i])
			if err != nil {
				return o, false
			}
			o[i] = n
		}
		return o, true
	}
	x, ok1 := p(a)
	y, ok2 := p(b)
	if !ok1 || !ok2 {
		return false
	}
	for i := range x {
		if x[i] != y[i] {
			return x[i] > y[i]
		}
	}
	return false
}
