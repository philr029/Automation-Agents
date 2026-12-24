// Package state stores this device's identity. The private key is created here and never leaves the computer.
package state

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/json"
	"encoding/pem"
	"errors"
	"os"
	"path/filepath"
	"time"
)

type State struct {
	Server          string    `json:"server"`
	DeviceID        string    `json:"deviceId"`
	Serial          string    `json:"serial"`
	KeyPEM          string    `json:"keyPem"`
	CertificatePEM  string    `json:"certificatePem"`
	CAPEM           string    `json:"caPem"`
	NotAfter        time.Time `json:"notAfter"`
	IntervalMinutes int       `json:"intervalMinutes"`
	LastCheckIn     time.Time `json:"lastCheckIn"`
}

// LogName is the service log on Windows. Linux and macOS use the system log or a file set by the installer.
const LogName = "agent.log"

var ErrNotEnrolled = errors.New("this computer is not enrolled")

func file(dir string) string { return filepath.Join(dir, "device.json") }
func Load(dir string) (*State, error) {
	b, err := os.ReadFile(file(dir))
	if errors.Is(err, os.ErrNotExist) {
		return nil, ErrNotEnrolled
	}
	if err != nil {
		return nil, err
	}
	s := &State{}
	return s, json.Unmarshal(b, s)
}

// Save replaces the file in one step, so a power cut cannot leave half an identity.
func (s *State) Save(dir string) error {
	if err := secureDir(dir); err != nil {
		return err
	}
	b, _ := json.MarshalIndent(s, "", "  ")
	t, err := os.CreateTemp(dir, "device-*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(t.Name())
	if _, err = t.Write(b); err == nil {
		err = t.Sync()
	}
	if e := t.Close(); err == nil {
		err = e
	}
	if err != nil {
		return err
	}
	if err = keepOwner(dir, t.Name()); err != nil {
		return err
	}
	return os.Rename(t.Name(), file(dir))
}
func Remove(dir string) error {
	if err := os.Remove(file(dir)); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	removeDir(dir)
	return nil
}

// NewKey makes a P-256 key and a certificate request that proves the agent holds it.
func NewKey() (keyPEM, csrPEM string, err error) {
	k, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return
	}
	kb, err := x509.MarshalPKCS8PrivateKey(k)
	if err != nil {
		return
	}
	cb, err := x509.CreateCertificateRequest(rand.Reader, &x509.CertificateRequest{Subject: pkix.Name{CommonName: "sentinelpatch-device"}}, k)
	if err != nil {
		return
	}
	return string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: kb})), string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE REQUEST", Bytes: cb})), nil
}
func (s *State) Key() (*ecdsa.PrivateKey, error) {
	b, _ := pem.Decode([]byte(s.KeyPEM))
	if b == nil {
		return nil, errors.New("the device key is damaged")
	}
	k, err := x509.ParsePKCS8PrivateKey(b.Bytes)
	if err != nil {
		return nil, err
	}
	e, ok := k.(*ecdsa.PrivateKey)
	if !ok {
		return nil, errors.New("the device key has the wrong type")
	}
	return e, nil
}

// CheckCertificate confirms that the issued certificate is for our key and was signed by the authority we enrolled with.
func (s *State) CheckCertificate() error {
	parse := func(p string) (*x509.Certificate, error) {
		b, _ := pem.Decode([]byte(p))
		if b == nil {
			return nil, errors.New("the server sent an unreadable certificate")
		}
		return x509.ParseCertificate(b.Bytes)
	}
	c, err := parse(s.CertificatePEM)
	if err != nil {
		return err
	}
	ca, err := parse(s.CAPEM)
	if err != nil {
		return err
	}
	pool := x509.NewCertPool()
	pool.AddCert(ca)
	if _, err = c.Verify(x509.VerifyOptions{Roots: pool, KeyUsages: []x509.ExtKeyUsage{x509.ExtKeyUsageClientAuth}}); err != nil {
		return err
	}
	k, err := s.Key()
	if err != nil {
		return err
	}
	if !k.PublicKey.Equal(c.PublicKey) || c.Subject.CommonName != s.DeviceID {
		return errors.New("the certificate does not belong to this device")
	}
	s.NotAfter = c.NotAfter
	return nil
}
