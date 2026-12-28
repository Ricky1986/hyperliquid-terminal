package api

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"hyperliquid-terminal/backend/internal/config"
)

type pingResult struct{ err error }

func (p pingResult) PingContext(context.Context) error { return p.err }

func TestHealthEndpoints(t *testing.T) {
	for _, tt := range []struct {
		path   string
		err    error
		status int
		body   string
	}{
		{"/healthz", errors.New("offline"), 200, "ok"},
		{"/readyz", nil, 200, "ready"},
		{"/readyz", errors.New("offline"), 503, "database_unavailable"},
	} {
		w := httptest.NewRecorder()
		New(config.Config{}, pingResult{tt.err}, nil).ServeHTTP(w, httptest.NewRequest(http.MethodGet, tt.path, nil))
		if w.Code != tt.status || !strings.Contains(w.Body.String(), tt.body) {
			t.Errorf("%s returned %d %s", tt.path, w.Code, w.Body)
		}
	}
}

func TestConfigOrigin(t *testing.T) {
	cfg := config.Config{Network: "testnet", Origin: "http://localhost:5173"}
	router := New(cfg, pingResult{}, nil)
	for _, tt := range []struct {
		method, origin string
		status         int
	}{
		{http.MethodGet, "", 200},
		{http.MethodGet, cfg.Origin, 200},
		{http.MethodOptions, cfg.Origin, 204},
		{http.MethodGet, "https://other.example", 403},
	} {
		w := httptest.NewRecorder()
		req := httptest.NewRequest(tt.method, "/api/config", nil)
		req.Header.Set("Origin", tt.origin)
		router.ServeHTTP(w, req)
		if w.Code != tt.status || (tt.origin == cfg.Origin && w.Header().Get("Access-Control-Allow-Origin") != cfg.Origin) {
			t.Errorf("%s %q returned %d and headers %v", tt.method, tt.origin, w.Code, w.Header())
		}
		if tt.status == 200 && !strings.Contains(w.Body.String(), "testnet") {
			t.Errorf("config missing network: %s", w.Body)
		}
	}
}
