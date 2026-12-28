package exchange

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"
)

type Info struct {
	url    string
	client *http.Client
}

func NewInfo(network string) Info {
	url := "https://api.hyperliquid-testnet.xyz/info"
	if network == "mainnet" {
		url = "https://api.hyperliquid.xyz/info"
	}
	return Info{url: url, client: &http.Client{Timeout: 8 * time.Second}}
}

var ErrRateLimited = errors.New("Hyperliquid rate limit reached")

func (i Info) query(ctx context.Context, kind, user string, output any) error {
	body, err := json.Marshal(map[string]string{"type": kind, "user": user})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, i.url, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := i.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusTooManyRequests {
		return ErrRateLimited
	}
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("Hyperliquid response status %d", resp.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(output)
}

type SubAccount struct {
	Address string `json:"subAccountUser"`
}

func (i Info) SubAccounts(ctx context.Context, user string) ([]SubAccount, error) {
	var accounts []SubAccount
	err := i.query(ctx, "subAccounts", user, &accounts)
	return accounts, err
}

type Fill struct {
	ID        uint64 `json:"tid"`
	Coin      string `json:"coin"`
	Side      string `json:"side"`
	Price     string `json:"px"`
	Size      string `json:"sz"`
	Fee       string `json:"fee"`
	FeeToken  string `json:"feeToken"`
	ClosedPnL string `json:"closedPnl"`
	Time      uint64 `json:"time"`
}

func (i Info) UserFills(ctx context.Context, user string) ([]Fill, error) {
	var fills []Fill
	err := i.query(ctx, "userFills", user, &fills)
	return fills, err
}
