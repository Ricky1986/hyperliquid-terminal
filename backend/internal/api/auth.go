package api

import (
	"encoding/hex"
	"errors"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"hyperliquid-terminal/backend/internal/auth"
)

const sessionCookie = "hl_session"
const sessionUser = "authenticatedUser"

type authAPI struct {
	service auth.Service
	secure  bool
}

type challengeInput struct {
	Address string `json:"address" binding:"required"`
}

type proofInput struct {
	ID        string `json:"id" binding:"required,len=64"`
	Signature string `json:"signature" binding:"required,len=132"`
}

func (a authAPI) routes(group *gin.RouterGroup) {
	group.POST("/auth/challenge", limitRequests(0.5, 5), a.challenge("login"))
	group.POST("/auth/session", limitRequests(0.5, 5), a.verify("login"))
	group.DELETE("/auth/session", a.logout)
	member := group.Group("", a.requireSession)
	member.GET("/me", a.profile)
	member.PATCH("/me", a.rename)
	member.POST("/me/wallets/challenge", limitRequests(0.5, 5), a.challenge("bind"))
	member.POST("/me/wallets", limitRequests(0.5, 5), a.verify("bind"))
}

func (a authAPI) challenge(purpose string) gin.HandlerFunc {
	return func(c *gin.Context) {
		var input challengeInput
		if err := c.ShouldBindJSON(&input); err != nil {
			fail(c, http.StatusBadRequest, "invalid_body")
			return
		}
		address, valid := auth.NormalizeAddress(input.Address)
		if !valid {
			fail(c, http.StatusBadRequest, "invalid_wallet")
			return
		}
		result, err := a.service.Issue(c.Request.Context(), address, purpose, userID(c))
		if err != nil {
			fail(c, http.StatusServiceUnavailable, "database_unavailable")
			return
		}
		c.JSON(http.StatusCreated, result)
	}
}

func (a authAPI) verify(purpose string) gin.HandlerFunc {
	return func(c *gin.Context) {
		var input proofInput
		if err := c.ShouldBindJSON(&input); err != nil || !isToken(input.ID) {
			fail(c, http.StatusBadRequest, "invalid_body")
			return
		}
		token, err := a.service.Verify(c.Request.Context(), input.ID, input.Signature, purpose, userID(c))
		switch {
		case errors.Is(err, auth.ErrInvalidProof):
			fail(c, http.StatusUnauthorized, "invalid_wallet_proof")
		case errors.Is(err, auth.ErrWalletInUse):
			fail(c, http.StatusConflict, "wallet_in_use")
		case err != nil:
			fail(c, http.StatusServiceUnavailable, "database_unavailable")
		case purpose == "login":
			a.setCookie(c, token, int(auth.SessionTTL.Seconds()))
			c.Status(http.StatusNoContent)
		default:
			c.Status(http.StatusNoContent)
		}
	}
}

func (a authAPI) setCookie(c *gin.Context, token string, maxAge int) {
	c.SetSameSite(http.SameSiteStrictMode)
	c.SetCookie(sessionCookie, token, maxAge, "/api", "", a.secure, true)
}

func (a authAPI) requireSession(c *gin.Context) {
	token, err := c.Cookie(sessionCookie)
	if err != nil || !isToken(token) {
		fail(c, http.StatusUnauthorized, "unauthenticated")
		return
	}
	id, err := a.service.Lookup(c.Request.Context(), token)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		fail(c, http.StatusUnauthorized, "unauthenticated")
		return
	}
	if err != nil {
		fail(c, http.StatusServiceUnavailable, "database_unavailable")
		return
	}
	c.Set(sessionUser, id)
	c.Next()
}

func (a authAPI) logout(c *gin.Context) {
	token, err := c.Cookie(sessionCookie)
	if err == nil && isToken(token) {
		if err := a.service.Revoke(c.Request.Context(), token); err != nil {
			fail(c, http.StatusServiceUnavailable, "database_unavailable")
			return
		}
	}
	a.setCookie(c, "", -1)
	c.Status(http.StatusNoContent)
}

func (a authAPI) profile(c *gin.Context) {
	user, wallets, err := a.service.Profile(c.Request.Context(), userID(c))
	if err != nil {
		fail(c, http.StatusServiceUnavailable, "database_unavailable")
		return
	}
	c.JSON(http.StatusOK, gin.H{"user": user, "wallets": wallets})
}

func (a authAPI) rename(c *gin.Context) {
	var input struct {
		Name string `json:"name" binding:"max=100"`
	}
	if err := c.ShouldBindJSON(&input); err != nil {
		fail(c, http.StatusBadRequest, "invalid_body")
		return
	}
	if err := a.service.Rename(c.Request.Context(), userID(c), strings.TrimSpace(input.Name)); err != nil {
		fail(c, http.StatusServiceUnavailable, "database_unavailable")
		return
	}
	c.Status(http.StatusNoContent)
}

func isToken(value string) bool {
	if len(value) != 64 {
		return false
	}
	_, err := hex.DecodeString(value)
	return err == nil
}

func userID(c *gin.Context) uint64 {
	value, _ := c.Get(sessionUser)
	id, _ := value.(uint64)
	return id
}
