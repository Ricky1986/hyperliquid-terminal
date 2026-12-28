package config

import (
	"os"
	"path/filepath"
	"testing"
)

func TestValidate(t *testing.T) {
	tests := []struct {
		network, origin, dsn string
		secure, valid        bool
	}{
		{"testnet", "http://localhost:5173", "dsn", false, true},
		{"mainnet", "https://terminal.example", "dsn", true, true},
		{"unknown", "http://localhost:5173", "dsn", false, false},
		{"testnet", "http://localhost:5173/path", "dsn", false, false},
		{"testnet", "http://user@localhost:5173", "dsn", false, false},
		{"testnet", "https://terminal.example", "dsn", false, false},
		{"testnet", "http://localhost:5173", "", false, false},
	}
	for _, tt := range tests {
		cfg := Config{Network: tt.network, Origin: tt.origin, DSN: tt.dsn, SecureCookie: tt.secure}
		if err := cfg.validate(); (err == nil) != tt.valid {
			t.Errorf("validate %q / %q: %v", tt.network, tt.origin, err)
		}
	}
}

func TestStaticDirValidation(t *testing.T) {
	cfg := Config{Network: "testnet", Origin: "http://localhost:8080", DSN: "dsn"}
	cfg.StaticDir = filepath.Join(t.TempDir(), "missing")
	if err := cfg.validate(); err == nil {
		t.Fatal("APP_STATIC_DIR without index.html should be rejected")
	}

	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte("<!doctype html>"), 0o644); err != nil {
		t.Fatal(err)
	}
	cfg.StaticDir = dir
	if err := cfg.validate(); err != nil {
		t.Fatalf("valid static dir rejected: %v", err)
	}
}
