// Package client talks to the SentinelPatch server. The agent only ever sends: no response can make it run anything.
package client

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/ecdsa"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/philr029/automation-agents/sentinelpatch/agent/internal/collect"
	"github.com/philr029/automation-agents/sentinelpatch/agent/internal/inventory"
	"github.com/philr029/automation-agents/sentinelpatch/agent/internal/state"
)

type Refused struct {
	Status  int
	Message string
}

func (r *Refused) Error() string {
	return fmt.Sprintf("the server refused: %s (%d)", r.Message, r.Status)
}

var httpc = &http.Client{Timeout: 2 * time.Minute, Transport: &http.Transport{Proxy: http.ProxyFromEnvironment, TLSClientConfig: &tls.Config{MinVersion: tls.VersionTLS12}, TLSHandshakeTimeout: 20 * time.Second},
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

// CheckServer accepts HTTPS addresses. Plain HTTP is allowed only to this same computer, for development.
func CheckServer(s string) (string, error) {
	u, err := url.Parse(strings.TrimRight(strings.TrimSpace(s), "/"))
	if err != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Path != "" {
		return "", errors.New("the server must be an address such as https://sentinelpatch.example.com")
	}
	ip := net.ParseIP(u.Hostname())
	if u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "localhost" || ip != nil && ip.IsLoopback())) {
		return "", errors.New("the server address must start with https://")
	}
	return u.String(), nil
}
func platform() string {
	if runtime.GOOS == "darwin" {
		return "macos"
	}
	return runtime.GOOS
}

// SigningText must match the server exactly.
func SigningText(method, path, ts, nonce string, body []byte) []byte {
	h := sha256.Sum256(body)
	return []byte(strings.Join([]string{"SP1", method, path, ts, nonce, hex.EncodeToString(h[:])}, "\n"))
}
func post(ctx context.Context, server, path string, body any, st *state.State, out any) error {
	j, err := json.Marshal(body)
	if err != nil {
		return err
	}
	var z bytes.Buffer
	g := gzip.NewWriter(&z)
	_, _ = g.Write(j)
	_ = g.Close()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, server+path, bytes.NewReader(z.Bytes()))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Content-Encoding", "gzip")
	req.Header.Set("User-Agent", "SentinelPatch-Agent")
	if st != nil {
		k, err := st.Key()
		if err != nil {
			return err
		}
		n := make([]byte, 18)
		if _, err = rand.Read(n); err != nil {
			return err
		}
		ts, nonce := strconv.FormatInt(time.Now().Unix(), 10), base64.RawURLEncoding.EncodeToString(n)
		h := sha256.Sum256(SigningText(http.MethodPost, path, ts, nonce, z.Bytes()))
		sig, err := ecdsa.SignASN1(rand.Reader, k, h[:])
		if err != nil {
			return err
		}
		req.Header.Set("X-SP-Serial", st.Serial)
		req.Header.Set("X-SP-Timestamp", ts)
		req.Header.Set("X-SP-Nonce", nonce)
		req.Header.Set("X-SP-Signature", base64.StdEncoding.EncodeToString(sig))
	}
	res, err := httpc.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	b, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return err
	}
	if res.StatusCode != http.StatusOK {
		var e struct{ Error string }
		_ = json.Unmarshal(b, &e)
		if e.Error == "" {
			e.Error = http.StatusText(res.StatusCode)
		}
		return &Refused{res.StatusCode, e.Error}
	}
	return json.Unmarshal(b, out)
}

type issued struct {
	DeviceID        string `json:"deviceId"`
	Serial          string `json:"serial"`
	CertificatePEM  string `json:"certificatePem"`
	CAPEM           string `json:"caPem"`
	IntervalMinutes int    `json:"intervalMinutes"`
}

func Enrol(ctx context.Context, server, code, hostname, version string) (*state.State, error) {
	server, err := CheckServer(server)
	if err != nil {
		return nil, err
	}
	m, err := collect.MachineHash()
	if err != nil {
		return nil, err
	}
	key, csr, err := state.NewKey()
	if err != nil {
		return nil, err
	}
	var r issued
	if err = post(ctx, server, "/api/agent/v1/enrol", map[string]string{"token": code, "csrPem": csr, "hostname": hostname, "platform": platform(), "machineHash": m, "agentVersion": version}, nil, &r); err != nil {
		return nil, err
	}
	s := &state.State{Server: server, DeviceID: r.DeviceID, Serial: r.Serial, KeyPEM: key, CertificatePEM: r.CertificatePEM, CAPEM: r.CAPEM, IntervalMinutes: r.IntervalMinutes}
	return s, s.CheckCertificate()
}
func Submit(ctx context.Context, s *state.State, i *inventory.Inventory) error {
	var r struct {
		IntervalMinutes int `json:"intervalMinutes"`
	}
	if err := post(ctx, s.Server, "/api/agent/v1/inventory", i, s, &r); err != nil {
		return err
	}
	s.LastCheckIn = time.Now().UTC().Truncate(time.Second)
	if r.IntervalMinutes >= 15 && r.IntervalMinutes <= 1440 {
		s.IntervalMinutes = r.IntervalMinutes
	}
	return nil
}

// Rotate swaps the key and certificate once two thirds of the certificate's life has passed, or when forced.
func Rotate(ctx context.Context, s *state.State, force bool) (bool, error) {
	if !force && time.Until(s.NotAfter) > 30*24*time.Hour {
		return false, nil
	}
	key, csr, err := state.NewKey()
	if err != nil {
		return false, err
	}
	var r issued
	if err = post(ctx, s.Server, "/api/agent/v1/rotate", map[string]string{"csrPem": csr}, s, &r); err != nil {
		return false, err
	}
	n := *s
	n.KeyPEM, n.Serial, n.CertificatePEM = key, r.Serial, r.CertificatePEM // the authority we first enrolled with stays pinned
	if err = n.CheckCertificate(); err != nil {
		return false, err
	}
	*s = n
	return true, nil
}
func Unenrol(ctx context.Context, s *state.State) error {
	return post(ctx, s.Server, "/api/agent/v1/unenrol", map[string]string{}, s, &struct{}{})
}
func Get(ctx context.Context, address string, limit int64) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, err
	}
	res, err := httpc.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, &Refused{res.StatusCode, http.StatusText(res.StatusCode)}
	}
	b, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if int64(len(b)) > limit {
		return nil, errors.New("the download is larger than expected")
	}
	return b, err
}
