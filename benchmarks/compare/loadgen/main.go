// Command loadgen drives an HTTP endpoint and reports throughput and latency
// percentiles as JSON. It uses only the Go standard library.
//
// Connections are spread over several loopback source addresses
// (127.0.0.1, 127.0.0.2, ...) so that servers with per-address limits, such
// as Riegelwerk's five active slots per client IP, are measured at capacity
// rather than at their abuse limit. Every stack under test gets the same
// treatment.
//
// Closed loop (-rate 0): each connection sends its next request as soon as
// the previous response arrives. This finds maximum throughput.
// Open loop (-rate N): requests are scheduled at a fixed total rate and
// latency is measured from the scheduled start time, so queueing delay is
// included (no coordinated omission).
package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/tls"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

type headers []string

func (h *headers) String() string     { return strings.Join(*h, ", ") }
func (h *headers) Set(v string) error { *h = append(*h, v); return nil }

type result struct {
	Label        string         `json:"label"`
	URL          string         `json:"url"`
	Mode         string         `json:"mode"`
	Connections  int            `json:"connections"`
	TargetRate   float64        `json:"target_rate,omitempty"`
	Seconds      float64        `json:"seconds"`
	Requests     int64          `json:"requests"`
	OK           int64          `json:"ok"`
	Errors       int64          `json:"errors"`
	Status       map[string]int `json:"status"`
	RPS          float64        `json:"rps"`
	BytesPerSec  float64        `json:"bytes_per_sec"`
	MeanMs       float64        `json:"mean_ms"`
	P50Ms        float64        `json:"p50_ms"`
	P90Ms        float64        `json:"p90_ms"`
	P99Ms        float64        `json:"p99_ms"`
	P999Ms       float64        `json:"p999_ms"`
	MaxMs        float64        `json:"max_ms"`
	NewConns     int64          `json:"new_connections"`
	TLSGroup     string         `json:"tls_group,omitempty"`
	FirstFailure string         `json:"first_failure,omitempty"`
}

func uuid() string {
	b := make([]byte, 16)
	rand.Read(b)
	b[6] = b[6]&0x0f | 0x40
	b[8] = b[8]&0x3f | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

func main() {
	var hs headers
	target := flag.String("url", "", "URL to request")
	method := flag.String("method", "GET", "HTTP method")
	body := flag.String("body", "", "request body; {{uuid}} and {{item}} are replaced per request")
	items := flag.String("items", "", "comma-separated values for {{item}}, used in rotation")
	conns := flag.Int("c", 32, "connections")
	perIP := flag.Int("per-ip", 4, "connections per loopback source address")
	duration := flag.Duration("d", 20*time.Second, "measured duration")
	warmup := flag.Duration("warmup", 5*time.Second, "unmeasured warm-up")
	rate := flag.Float64("rate", 0, "total requests per second (0 = closed loop)")
	expect := flag.Int("expect", 200, "expected status code")
	session := flag.String("session", "", "path to GET once per connection to obtain a cookie")
	closeConn := flag.Bool("close", false, "open a new connection for every request")
	curve := flag.String("tls-group", "", "restrict the client to one key exchange: X25519MLKEM768 or X25519")
	label := flag.String("label", "", "label stored in the result")
	flag.Var(&hs, "H", "header 'Name: value' (repeatable)")
	flag.Parse()
	if *target == "" {
		fmt.Fprintln(os.Stderr, "missing -url")
		os.Exit(2)
	}
	var rotation []string
	if *items != "" {
		rotation = strings.Split(*items, ",")
	}

	tlsConfig := &tls.Config{InsecureSkipVerify: true, MinVersion: tls.VersionTLS13}
	switch *curve {
	case "X25519MLKEM768":
		tlsConfig.CurvePreferences = []tls.CurveID{tls.X25519MLKEM768}
	case "X25519":
		tlsConfig.CurvePreferences = []tls.CurveID{tls.X25519}
	case "":
	default:
		fmt.Fprintln(os.Stderr, "unknown -tls-group")
		os.Exit(2)
	}

	var measuring atomic.Bool
	var requests, ok, errors, bytesRead, newConns atomic.Int64
	var statusMu sync.Mutex
	status := map[string]int{}
	var failMu sync.Mutex
	firstFailure := ""
	latencies := make([][]time.Duration, *conns)

	start := time.Now()
	end := start.Add(*warmup + *duration)
	measureFrom := start.Add(*warmup)
	var wg sync.WaitGroup
	for w := 0; w < *conns; w++ {
		wg.Add(1)
		go func(w int) {
			defer wg.Done()
			source := &net.TCPAddr{IP: net.IPv4(127, 0, byte((w / *perIP) / 250), byte(1+(w / *perIP)%250))}
			dialer := &net.Dialer{LocalAddr: source, Timeout: 10 * time.Second}
			transport := &http.Transport{
				DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
					if measuring.Load() {
						newConns.Add(1)
					}
					return dialer.DialContext(ctx, network, addr)
				},
				TLSClientConfig:     tlsConfig,
				MaxIdleConnsPerHost: 1,
				MaxConnsPerHost:     1,
				DisableKeepAlives:   *closeConn,
				DisableCompression:  true,
				ForceAttemptHTTP2:   false,
			}
			client := &http.Client{Transport: transport, Timeout: 30 * time.Second,
				CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
			cookie := ""
			if *session != "" {
				base := (*target)[:strings.Index((*target)[8:], "/")+8]
				if r, err := client.Get(base + *session); err == nil {
					io.Copy(io.Discard, r.Body)
					r.Body.Close()
					if c := r.Header.Get("Set-Cookie"); c != "" {
						cookie = strings.SplitN(c, ";", 2)[0]
					}
				}
			}
			var interval time.Duration
			next := start.Add(time.Duration(float64(w) / float64(*conns) * float64(time.Second) / max(*rate, 1) * float64(*conns)))
			if *rate > 0 {
				interval = time.Duration(float64(time.Second) * float64(*conns) / *rate)
			}
			n := w
			for {
				scheduled := time.Now()
				if *rate > 0 {
					if next.After(end) {
						return
					}
					if d := time.Until(next); d > 0 {
						time.Sleep(d)
					}
					scheduled = next
					next = next.Add(interval)
				} else if scheduled.After(end) {
					return
				}
				payload := strings.ReplaceAll(*body, "{{uuid}}", uuid())
				if len(rotation) > 0 {
					payload = strings.ReplaceAll(payload, "{{item}}", rotation[n%len(rotation)])
				}
				n += *conns
				var reader io.Reader
				if payload != "" {
					reader = bytes.NewBufferString(payload)
				}
				req, _ := http.NewRequest(*method, *target, reader)
				for _, h := range hs {
					parts := strings.SplitN(h, ":", 2)
					req.Header.Set(strings.TrimSpace(parts[0]), strings.TrimSpace(parts[1]))
				}
				if cookie != "" {
					req.Header.Set("Cookie", cookie)
				}
				resp, err := client.Do(req)
				code := "error"
				size := int64(0)
				if err == nil {
					size, _ = io.Copy(io.Discard, resp.Body)
					resp.Body.Close()
					code = fmt.Sprint(resp.StatusCode)
				}
				elapsed := time.Since(scheduled)
				if !measuring.Load() {
					if time.Now().After(measureFrom) {
						measuring.Store(true)
					}
					continue
				}
				if scheduled.Before(measureFrom) {
					continue
				}
				requests.Add(1)
				bytesRead.Add(size)
				statusMu.Lock()
				status[code]++
				statusMu.Unlock()
				if err == nil && resp.StatusCode == *expect {
					ok.Add(1)
					latencies[w] = append(latencies[w], elapsed)
				} else {
					errors.Add(1)
					failMu.Lock()
					if firstFailure == "" {
						if err != nil {
							firstFailure = err.Error()
						} else {
							firstFailure = "status " + code
						}
					}
					failMu.Unlock()
				}
			}
		}(w)
	}
	// Flip to measuring at the end of warm-up even if no request completes then.
	go func() { time.Sleep(time.Until(measureFrom)); measuring.Store(true) }()
	wg.Wait()

	var all []time.Duration
	for _, l := range latencies {
		all = append(all, l...)
	}
	sort.Slice(all, func(i, j int) bool { return all[i] < all[j] })
	pct := func(p float64) float64 {
		if len(all) == 0 {
			return 0
		}
		i := int(p*float64(len(all))+0.5) - 1
		if i < 0 {
			i = 0
		}
		if i >= len(all) {
			i = len(all) - 1
		}
		return float64(all[i].Microseconds()) / 1000
	}
	var sum time.Duration
	for _, d := range all {
		sum += d
	}
	seconds := duration.Seconds()
	res := result{Label: *label, URL: *target, Mode: "closed", Connections: *conns, Seconds: seconds,
		Requests: requests.Load(), OK: ok.Load(), Errors: errors.Load(), Status: status,
		RPS: float64(ok.Load()) / seconds, BytesPerSec: float64(bytesRead.Load()) / seconds,
		P50Ms: pct(.50), P90Ms: pct(.90), P99Ms: pct(.99), P999Ms: pct(.999), NewConns: newConns.Load(),
		FirstFailure: firstFailure}
	if *rate > 0 {
		res.Mode = "open"
		res.TargetRate = *rate
	}
	if len(all) > 0 {
		res.MeanMs = float64(sum.Microseconds()) / 1000 / float64(len(all))
		res.MaxMs = float64(all[len(all)-1].Microseconds()) / 1000
	}
	// With -tls-group the client offers exactly one group, so a completed
	// handshake used it.
	res.TLSGroup = *curve
	out, _ := json.MarshalIndent(res, "", "  ")
	fmt.Println(string(out))
}
