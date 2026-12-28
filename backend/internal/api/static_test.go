package api

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"hyperliquid-terminal/backend/internal/config"
)

// staticDir 用临时目录模拟前端构建产物：index.html + 带哈希的 /assets/ 资源。
func staticDir(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte("<!doctype html><title>terminal</title>"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(dir, "assets"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "assets", "app.js"), []byte("console.log(1)"), 0o644); err != nil {
		t.Fatal(err)
	}
	return dir
}

func serveStatic(t *testing.T, method, path string) *httptest.ResponseRecorder {
	t.Helper()
	cfg := config.Config{Network: "testnet", Origin: "http://localhost:8080", StaticDir: staticDir(t)}
	w := httptest.NewRecorder()
	New(cfg, pingResult{}, nil).ServeHTTP(w, httptest.NewRequest(method, path, nil))
	return w
}

func TestStaticRootServesIndex(t *testing.T) {
	w := serveStatic(t, http.MethodGet, "/")
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), "<!doctype html>") {
		t.Fatalf("GET / = %d %q", w.Code, w.Body.String())
	}
	if got := w.Header().Get("Cache-Control"); got != "no-cache" {
		t.Fatalf("GET / Cache-Control = %q", got)
	}
}

func TestStaticSPAFallback(t *testing.T) {
	// 前端路由在磁盘上没有文件，必须回退 index.html。
	w := serveStatic(t, http.MethodGet, "/trade/BTC")
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), "<!doctype html>") {
		t.Fatalf("GET /trade/BTC = %d %q", w.Code, w.Body.String())
	}
}

func TestStaticServesHashedAsset(t *testing.T) {
	w := serveStatic(t, http.MethodGet, "/assets/app.js")
	if w.Code != http.StatusOK {
		t.Fatalf("GET /assets/app.js = %d", w.Code)
	}
	if got := w.Header().Get("Cache-Control"); got != "public, max-age=31536000, immutable" {
		t.Fatalf("Cache-Control = %q", got)
	}
}

func TestStaticDoesNotSwallowAPIRoutes(t *testing.T) {
	w := serveStatic(t, http.MethodGet, "/api/nope")
	if w.Code != http.StatusNotFound {
		t.Fatalf("GET /api/nope = %d, want 404", w.Code)
	}
	if !strings.HasPrefix(w.Body.String(), "{") {
		t.Fatalf("GET /api/nope 应返回 JSON，实际：%q", w.Body.String())
	}
}

func TestStaticRejectsNonGet(t *testing.T) {
	w := serveStatic(t, http.MethodPost, "/anything")
	if w.Code != http.StatusMethodNotAllowed {
		t.Fatalf("POST /anything = %d, want 405", w.Code)
	}
}

func TestStaticHealthStillWorks(t *testing.T) {
	if w := serveStatic(t, http.MethodGet, "/healthz"); w.Code != http.StatusOK {
		t.Fatalf("GET /healthz = %d", w.Code)
	}
}
