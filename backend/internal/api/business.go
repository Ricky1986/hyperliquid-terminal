package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strings"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"hyperliquid-terminal/backend/internal/auth"
	"hyperliquid-terminal/backend/internal/exchange"
)

type businessAPI struct {
	db      *gorm.DB
	info    exchange.Info
	network string
}

type preference struct {
	UserID   uint64 `gorm:"primaryKey"`
	Locale   string
	Settings string
}

type favorite struct {
	UserID  uint64
	Network string
	Symbol  string
}

type tradingAccount struct {
	UserID  uint64 `json:"-"`
	Network string `json:"network"`
	Address string `json:"address"`
	Label   string `json:"label"`
}

type tradeFill struct {
	Network     string
	Address     string
	TID         uint64 `gorm:"column:tid"`
	Coin        string
	Side        string
	Price       string
	Size        string
	Fee         string
	FeeToken    string
	ClosedPnL   string `gorm:"column:closed_pnl"`
	TimestampMS uint64 `gorm:"column:timestamp_ms"`
}

func (b businessAPI) routes(group *gin.RouterGroup) {
	group.GET("/me/preferences", b.getPreferences)
	group.PUT("/me/preferences", b.putPreferences)
	group.GET("/me/favorites", b.getFavorites)
	group.PUT("/me/favorites/:symbol", b.putFavorite)
	group.DELETE("/me/favorites/:symbol", b.deleteFavorite)
	group.GET("/me/accounts", b.accounts)
	group.PUT("/me/accounts/:address", limitRequests(1, 2), b.putAccount)
	group.DELETE("/me/accounts/:address", b.deleteAccount)
	group.POST("/me/accounts/:address/fills/sync", limitRequests(0.25, 2), b.syncFills)
	group.GET("/me/accounts/:address/stats", b.stats)
}

func (b businessAPI) getPreferences(c *gin.Context) {
	var value preference
	err := b.db.WithContext(c.Request.Context()).Take(&value, "user_id = ?", userID(c)).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		c.JSON(http.StatusOK, gin.H{"locale": "zh", "settings": gin.H{}})
		return
	}
	if !databaseOK(c, err) {
		return
	}
	c.JSON(http.StatusOK, gin.H{"locale": value.Locale, "settings": json.RawMessage(value.Settings)})
}

func (b businessAPI) putPreferences(c *gin.Context) {
	var value struct {
		Locale   string         `json:"locale" binding:"required,oneof=zh en"`
		Settings map[string]any `json:"settings" binding:"required"`
	}
	if err := c.ShouldBindJSON(&value); err != nil {
		fail(c, http.StatusBadRequest, "invalid_body")
		return
	}
	raw, err := json.Marshal(value.Settings)
	if err != nil || len(raw) > 8<<10 {
		fail(c, http.StatusBadRequest, "invalid_settings")
		return
	}
	row := preference{UserID: userID(c), Locale: value.Locale, Settings: string(raw)}
	err = b.db.WithContext(c.Request.Context()).Clauses(clause.OnConflict{DoUpdates: clause.AssignmentColumns([]string{"locale", "settings"})}).Create(&row).Error
	if databaseOK(c, err) {
		c.Status(http.StatusNoContent)
	}
}

var symbolPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9:_-]{0,63}$`)
var decimalPattern = regexp.MustCompile(`^-?[0-9]{1,20}(\.[0-9]{1,18})?$`)

func (b businessAPI) getFavorites(c *gin.Context) {
	symbols := make([]string, 0)
	err := b.db.WithContext(c.Request.Context()).Model(&favorite{}).
		Where("user_id = ? AND network = ?", userID(c), b.network).Order("symbol").Pluck("symbol", &symbols).Error
	if databaseOK(c, err) {
		c.JSON(http.StatusOK, gin.H{"symbols": symbols})
	}
}

func (b businessAPI) putFavorite(c *gin.Context) {
	symbol := c.Param("symbol")
	if !symbolPattern.MatchString(symbol) {
		fail(c, http.StatusBadRequest, "invalid_symbol")
		return
	}
	row := favorite{UserID: userID(c), Network: b.network, Symbol: symbol}
	err := b.db.WithContext(c.Request.Context()).Clauses(clause.OnConflict{
		DoUpdates: clause.AssignmentColumns([]string{"symbol"}),
	}).Create(&row).Error
	if databaseOK(c, err) {
		c.Status(http.StatusNoContent)
	}
}

func (b businessAPI) deleteFavorite(c *gin.Context) {
	err := b.db.WithContext(c.Request.Context()).Where("user_id = ? AND network = ? AND symbol = ?", userID(c), b.network, c.Param("symbol")).Delete(&favorite{}).Error
	if databaseOK(c, err) {
		c.Status(http.StatusNoContent)
	}
}

func (b businessAPI) accounts(c *gin.Context) {
	rows := make([]tradingAccount, 0)
	err := b.db.WithContext(c.Request.Context()).Where("user_id = ? AND network = ?", userID(c), b.network).Order("label,address").Find(&rows).Error
	if databaseOK(c, err) {
		c.JSON(http.StatusOK, rows)
	}
}

func (b businessAPI) putAccount(c *gin.Context) {
	address, ok := accountParam(c)
	if !ok {
		return
	}
	var input struct {
		Label string `json:"label" binding:"max=100"`
	}
	if err := c.ShouldBindJSON(&input); err != nil {
		fail(c, http.StatusBadRequest, "invalid_body")
		return
	}
	user := userID(c)
	ctx := c.Request.Context()
	var wallets []auth.Wallet
	if !databaseOK(c, b.db.WithContext(ctx).Where("user_id = ?", user).Find(&wallets).Error) {
		return
	}
	verified := false
	for _, wallet := range wallets {
		if wallet.Address == address {
			verified = true
			break
		}
	}
	for _, wallet := range wallets {
		if verified {
			break
		}
		children, err := b.info.SubAccounts(ctx, wallet.Address)
		if err != nil {
			exchangeError(c, err)
			return
		}
		for _, child := range children {
			if strings.EqualFold(child.Address, address) {
				verified = true
				break
			}
		}
	}
	if !verified {
		fail(c, http.StatusForbidden, "unverified_trading_account")
		return
	}
	row := tradingAccount{UserID: user, Network: b.network, Address: address, Label: strings.TrimSpace(input.Label)}
	err := b.db.WithContext(ctx).Clauses(clause.OnConflict{DoUpdates: clause.AssignmentColumns([]string{"label"})}).Create(&row).Error
	if databaseOK(c, err) {
		c.Status(http.StatusNoContent)
	}
}

func (b businessAPI) deleteAccount(c *gin.Context) {
	address, ok := accountParam(c)
	if !ok {
		return
	}
	err := b.db.WithContext(c.Request.Context()).Where("user_id = ? AND network = ? AND address = ?", userID(c), b.network, address).
		Delete(&tradingAccount{}).Error
	if databaseOK(c, err) {
		c.Status(http.StatusNoContent)
	}
}

func (b businessAPI) accountAccess(c *gin.Context) (string, bool) {
	address, ok := accountParam(c)
	if !ok {
		return "", false
	}
	db := b.db.WithContext(c.Request.Context())
	var row tradingAccount
	err := db.Where("user_id = ? AND network = ? AND address = ?", userID(c), b.network, address).Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		fail(c, http.StatusNotFound, "trading_account_not_found")
		return "", false
	}
	return address, databaseOK(c, err)
}

func (b businessAPI) syncFills(c *gin.Context) {
	address, ok := b.accountAccess(c)
	if !ok {
		return
	}
	ctx := c.Request.Context()
	fills, err := b.info.UserFills(ctx, address)
	if err != nil {
		exchangeError(c, err)
		return
	}
	rows := make([]tradeFill, 0, len(fills))
	for _, fill := range fills {
		if !validFill(fill) {
			continue
		}
		rows = append(rows, tradeFill{Network: b.network, Address: address, TID: fill.ID, Coin: fill.Coin,
			Side: fill.Side, Price: fill.Price, Size: fill.Size, Fee: fill.Fee, FeeToken: fill.FeeToken, ClosedPnL: fill.ClosedPnL, TimestampMS: fill.Time})
	}
	if len(rows) > 0 {
		err = b.db.WithContext(ctx).Clauses(clause.OnConflict{DoUpdates: clause.AssignmentColumns([]string{"fee", "fee_token", "closed_pnl"})}).
			CreateInBatches(&rows, 200).Error
	}
	if databaseOK(c, err) {
		c.JSON(http.StatusOK, gin.H{"received": len(fills), "synced": len(rows)})
	}
}

func validFill(fill exchange.Fill) bool {
	return fill.Time != 0 && len(fill.Coin) >= 1 && len(fill.Coin) <= 64 &&
		len(fill.FeeToken) >= 1 && len(fill.FeeToken) <= 64 &&
		(fill.Side == "A" || fill.Side == "B") && decimalPattern.MatchString(fill.Price) && decimalPattern.MatchString(fill.Size) &&
		decimalPattern.MatchString(fill.Fee) && decimalPattern.MatchString(fill.ClosedPnL)
}

func (b businessAPI) stats(c *gin.Context) {
	address, ok := b.accountAccess(c)
	if !ok {
		return
	}
	rows := make([]struct {
		Coin       string `json:"coin"`
		FeeToken   string `json:"feeToken"`
		FillCount  uint64 `json:"fillCount"`
		Fee        string `json:"fee"`
		ClosedPnL  string `json:"closedPnl" gorm:"column:closed_pnl"`
		FirstTime  uint64 `json:"firstTime"`
		LatestTime uint64 `json:"latestTime"`
	}, 0)
	err := b.db.WithContext(c.Request.Context()).Model(&tradeFill{}).
		Where("network = ? AND address = ?", b.network, address).
		Select("coin, fee_token, COUNT(*) AS fill_count, SUM(fee) AS fee, SUM(closed_pnl) AS closed_pnl, MIN(timestamp_ms) AS first_time, MAX(timestamp_ms) AS latest_time").
		Group("coin, fee_token").Order("coin, fee_token").Scan(&rows).Error
	if databaseOK(c, err) {
		c.JSON(http.StatusOK, rows)
	}
}

func accountParam(c *gin.Context) (string, bool) {
	address, ok := auth.NormalizeAddress(c.Param("address"))
	if !ok {
		fail(c, http.StatusBadRequest, "invalid_wallet")
	}
	return address, ok
}

func databaseOK(c *gin.Context, err error) bool {
	if err != nil {
		fail(c, http.StatusServiceUnavailable, "database_unavailable")
	}
	return err == nil
}

func exchangeError(c *gin.Context, err error) {
	if errors.Is(err, exchange.ErrRateLimited) {
		c.Header("Retry-After", "5")
		fail(c, http.StatusTooManyRequests, "exchange_rate_limited")
		return
	}
	fail(c, http.StatusBadGateway, "exchange_unavailable")
}
