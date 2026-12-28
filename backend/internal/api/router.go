package api

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"hyperliquid-terminal/backend/internal/auth"
	"hyperliquid-terminal/backend/internal/config"
	"hyperliquid-terminal/backend/internal/exchange"
)

type databaseHealth interface {
	PingContext(context.Context) error
}

func New(cfg config.Config, db databaseHealth, store *gorm.DB) *gin.Engine {
	router := gin.New()
	// Proxy headers are ignored until a deployment explicitly configures trusted proxies.
	_ = router.SetTrustedProxies(nil)
	router.Use(gin.CustomRecoveryWithWriter(io.Discard, func(c *gin.Context, recovered any) {
		slog.Error("request panicked", "method", c.Request.Method, "route", c.FullPath())
		fail(c, http.StatusInternalServerError, "internal_error")
	}), func(c *gin.Context) {
		started := time.Now()
		c.Next()
		slog.Info("request", "method", c.Request.Method, "route", c.FullPath(),
			"status", c.Writer.Status(), "duration_ms", time.Since(started).Milliseconds())
	})

	router.GET("/healthz", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok"})
	})
	router.GET("/readyz", func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 2*time.Second)
		defer cancel()
		if err := db.PingContext(ctx); err != nil {
			fail(c, http.StatusServiceUnavailable, "database_unavailable")
			return
		}
		c.JSON(http.StatusOK, gin.H{"status": "ready"})
	})

	originHandler := origin(cfg.Origin)
	group := router.Group("/api", originHandler)
	group.Use(limitRequests(8, 24))
	group.Use(func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 16<<10)
		c.Next()
	})
	group.GET("/config", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"network": cfg.Network})
	})
	if store != nil {
		authHandlers := authAPI{service: auth.Service{DB: store, Origin: cfg.Origin, Network: cfg.Network}, secure: cfg.SecureCookie}
		authHandlers.routes(group)
		business := businessAPI{db: store, info: exchange.NewInfo(cfg.Network), network: cfg.Network}
		business.routes(group.Group("", authHandlers.requireSession))
	}
	// 单镜像部署：APP_STATIC_DIR 指向前端构建产物时，未匹配的路径交给静态站点。
	// NoRoute 只接未匹配的请求，API 路由不受影响。
	if cfg.StaticDir != "" {
		registerStatic(router, cfg.StaticDir, originHandler)
	} else {
		router.NoRoute(func(c *gin.Context) {
			if c.Request.Method == http.MethodOptions {
				originHandler(c)
				return
			}
			fail(c, http.StatusNotFound, "not_found")
		})
	}
	return router
}

func origin(allowed string) gin.HandlerFunc {
	return func(c *gin.Context) {
		requestOrigin := c.GetHeader("Origin")
		c.Header("Vary", "Origin")
		if requestOrigin != "" && requestOrigin != allowed {
			fail(c, http.StatusForbidden, "invalid_origin")
			return
		}
		if requestOrigin == allowed {
			c.Header("Access-Control-Allow-Origin", allowed)
			c.Header("Access-Control-Allow-Credentials", "true")
			c.Header("Access-Control-Allow-Headers", "Content-Type")
			c.Header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
		}
		if c.Request.Method == http.MethodOptions {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		c.Next()
	}
}

func fail(c *gin.Context, status int, code string) {
	c.AbortWithStatusJSON(status, gin.H{"error": gin.H{"code": code}})
}
