package database

import (
	"crypto/tls"
	"crypto/x509"
	"database/sql"
	"errors"
	"net"
	"os"

	"github.com/go-sql-driver/mysql"
)

func Open(rawDSN, caFile string) (*sql.DB, error) {
	dsn, err := mysql.ParseDSN(rawDSN)
	if err != nil {
		return nil, errors.New("invalid MYSQL_DSN")
	}
	if caFile != "" {
		host, _, err := net.SplitHostPort(dsn.Addr)
		if err != nil || dsn.Net != "tcp" {
			return nil, errors.New("MYSQL_TLS_CA requires a TCP DSN with a hostname and port")
		}
		cert, err := os.ReadFile(caFile)
		if err != nil {
			return nil, errors.New("could not load MYSQL_TLS_CA")
		}
		roots := x509.NewCertPool()
		if !roots.AppendCertsFromPEM(cert) {
			return nil, errors.New("MYSQL_TLS_CA contains no PEM certificates")
		}
		if err := mysql.RegisterTLSConfig("terminal-root-ca", &tls.Config{
			RootCAs: roots, ServerName: host, MinVersion: tls.VersionTLS12,
		}); err != nil {
			return nil, errors.New("could not register MySQL TLS settings")
		}
		dsn.TLSConfig = "terminal-root-ca"
		dsn.AllowFallbackToPlaintext = false
		dsn, err = mysql.ParseDSN(dsn.FormatDSN())
		if err != nil {
			return nil, errors.New("could not configure MySQL TLS")
		}
	}
	connector, err := mysql.NewConnector(dsn)
	if err != nil {
		return nil, errors.New("could not initialize MySQL connector")
	}
	return sql.OpenDB(connector), nil
}
