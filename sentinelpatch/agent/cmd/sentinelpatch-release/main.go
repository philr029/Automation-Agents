// Makes and signs release lists. Run it on the machine that holds the signing key, never on the web server.
package main

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/philr029/automation-agents/sentinelpatch/agent/internal/release"
)

var name = regexp.MustCompile(`^sentinelpatch-agent[-_].*?[-_](windows|linux|darwin)[-_](amd64|arm64)(\.[a-z.]+)?$`)

func main() {
	log.SetFlags(0)
	if len(os.Args) == 3 && os.Args[1] == "keygen" {
		pub, key, err := ed25519.GenerateKey(rand.Reader)
		must(err)
		f, err := os.OpenFile(os.Args[2], os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
		must(err)
		_, err = f.WriteString(base64.StdEncoding.EncodeToString(key.Seed()) + "\n")
		must(err)
		must(f.Close())
		fmt.Println(base64.StdEncoding.EncodeToString(pub))
		return
	}
	if len(os.Args) != 5 || os.Args[1] != "sign" {
		log.Fatal("usage: sentinelpatch-release keygen KEYFILE\n       sentinelpatch-release sign KEYFILE VERSION FOLDER")
	}
	raw, err := os.ReadFile(os.Args[2])
	must(err)
	seed, err := base64.StdEncoding.DecodeString(strings.TrimSpace(string(raw)))
	if err != nil || len(seed) != ed25519.SeedSize {
		log.Fatal("the key file is not valid")
	}
	key, dir := ed25519.NewKeyFromSeed(seed), os.Args[4]
	m := release.Manifest{Version: os.Args[3], PublishedAt: time.Now().UTC().Truncate(time.Second)}
	files, err := os.ReadDir(dir)
	must(err)
	kinds := map[string]string{"": "binary", ".exe": "binary", ".msi": "msi", ".deb": "deb", ".rpm": "rpm", ".pkg": "pkg", ".tar.gz": "archive"}
	for _, e := range files {
		p := name.FindStringSubmatch(e.Name())
		if p == nil {
			continue
		}
		b, err := os.ReadFile(filepath.Join(dir, e.Name()))
		must(err)
		h := sha256.Sum256(b)
		m.Files = append(m.Files, release.File{OS: p[1], Arch: p[2], Kind: kinds[p[3]], Name: e.Name(), SHA256: hex.EncodeToString(h[:]), Size: int64(len(b))})
	}
	b, err := json.MarshalIndent(m, "", "  ")
	must(err)
	sig := release.Sign(key, b)
	_, err = release.Verify(base64.StdEncoding.EncodeToString(key.Public().(ed25519.PublicKey)), b, sig)
	must(err)
	must(os.WriteFile(filepath.Join(dir, "release.json"), b, 0o644))
	must(os.WriteFile(filepath.Join(dir, "release.json.sig"), []byte(sig+"\n"), 0o644))
	fmt.Println("Signed", len(m.Files), "files for version", m.Version)
}
func must(err error) {
	if err != nil {
		log.Fatal(err)
	}
}
