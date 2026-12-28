package config

import (
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strconv"

	"github.com/joho/godotenv"
)

type Config struct {
	Addr         string
	Origin       string
	DSN          string
	MySQLTLSCA   string
	Network      string
	StaticDir    string
	SecureCookie bool
}

func Load() (Config, error) {
	if err := godotenv.Load(); err != nil && !os.IsNotExist(err) {
		return Config{}, fmt.Errorf("load backend environment: %w", err)
	}
	cfg := Config{
		Addr:       env("APP_ADDR", "127.0.0.1:8080"),
		Origin:     env("APP_ORIGIN", "http://localhost:5173"),
		DSN:        os.Getenv("MYSQL_DSN"),
		MySQLTLSCA: os.Getenv("MYSQL_TLS_CA"),
		Network:    env("HL_NETWORK", "testnet"),
		StaticDir:  os.Getenv("APP_STATIC_DIR"),
	}
	var err error
	cfg.SecureCookie, err = strconv.ParseBool(env("APP_COOKIE_SECURE", "false"))
	if err != nil {
		return Config{}, fmt.Errorf("APP_COOKIE_SECURE must be a boolean")
	}
	if err = cfg.validate(); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

func (cfg Config) validate() error {
	if cfg.Network != "testnet" && cfg.Network != "mainnet" {
		return fmt.Errorf("HL_NETWORK must be testnet or mainnet")
	}
	origin, err := url.Parse(cfg.Origin)
	if err != nil || origin.Hostname() == "" || origin.User != nil ||
		(origin.Scheme != "http" && origin.Scheme != "https") || origin.Path != "" ||
		origin.RawQuery != "" || origin.ForceQuery || origin.Fragment != "" {
		return fmt.Errorf("APP_ORIGIN must be an HTTP(S) origin with no path")
	}
	if cfg.DSN == "" {
		return fmt.Errorf("MYSQL_DSN is required")
	}
	if origin.Scheme == "https" && !cfg.SecureCookie {
		return fmt.Errorf("APP_COOKIE_SECURE must be true for HTTPS")
	}
	if cfg.StaticDir != "" {
		info, err := os.Stat(filepath.Join(cfg.StaticDir, "index.html"))
		if err != nil || info.IsDir() {
			return fmt.Errorf("APP_STATIC_DIR must contain index.html")
		}
	}
	return nil
}

func env(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}
