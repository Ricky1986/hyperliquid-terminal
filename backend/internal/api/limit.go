package api

import (
	"net/http"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/time/rate"
)

type visitor struct {
	limiter *rate.Limiter
	seen    time.Time
}

func limitRequests(requests rate.Limit, burst int) gin.HandlerFunc {
	var lock sync.Mutex
	visitors := make(map[string]visitor)
	nextSweep := time.Now().Add(time.Minute)
	return func(c *gin.Context) {
		now := time.Now()
		ip := c.ClientIP()
		lock.Lock()
		if now.After(nextSweep) {
			for key, existing := range visitors {
				if now.Sub(existing.seen) > 5*time.Minute {
					delete(visitors, key)
				}
			}
			nextSweep = now.Add(time.Minute)
		}
		entry, found := visitors[ip]
		if !found && len(visitors) < 10000 {
			entry.limiter = rate.NewLimiter(requests, burst)
		}
		allowed := entry.limiter != nil && entry.limiter.AllowN(now, 1)
		if entry.limiter != nil {
			entry.seen = now
			visitors[ip] = entry
		}
		lock.Unlock()
		if !allowed {
			c.Header("Retry-After", "1")
			fail(c, http.StatusTooManyRequests, "rate_limited")
			return
		}
		c.Next()
	}
}
