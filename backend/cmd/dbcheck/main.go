package main

import (
	"context"
	"fmt"
	"log"
	"time"

	"hyperliquid-terminal/backend/internal/config"
	"hyperliquid-terminal/backend/internal/database"
)

func main() {
	if err := check(); err != nil {
		log.Fatal(err)
	}
}

func check() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	db, err := database.Open(cfg.DSN, cfg.MySQLTLSCA)
	if err != nil {
		return err
	}
	defer db.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()
	var version string
	if err := db.QueryRowContext(ctx, "SELECT VERSION()").Scan(&version); err != nil {
		return fmt.Errorf("MySQL connection or authentication: %w", err)
	}
	var variable, cipher string
	if err := db.QueryRowContext(ctx, "SHOW SESSION STATUS LIKE 'Ssl_cipher'").Scan(&variable, &cipher); err != nil {
		return fmt.Errorf("verify MySQL TLS session: %w", err)
	}
	var tables int
	if err := db.QueryRowContext(ctx, "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'").Scan(&tables); err != nil {
		return fmt.Errorf("inspect MySQL schema: %w", err)
	}
	fmt.Printf("Connected to MySQL %s using TLS cipher %q, with %d tables visible\n", version, cipher, tables)
	return nil
}
