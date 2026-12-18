package middleware

import (
	"net/http"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

// RateLimiter is an in-memory fixed-window rate limiter keyed by client IP.
//
// It is process-local (not shared across instances) — suitable for protecting
// against accidental abuse and brute-force on auth endpoints. For a
// multi-instance deployment, replace with a shared store (e.g. Redis).
//
// The key is c.ClientIP(), which (once gin.SetTrustedProxies is configured in
// main.go) is the direct-connection address unless the request arrives via a
// trusted proxy. Spoofed X-Forwarded-For headers from untrusted hops are
// therefore never used as a rate-limit key.
//
// Two mechanisms keep memory bounded:
//   - pruneLocked drops windows that have elapsed (run every pruneEvery calls);
//   - maxEntries refuses to begin tracking brand-new keys once the map is full,
//     so an attacker cannot force unbounded growth with distinct IPs.
type RateLimiter struct {
	mu         sync.Mutex
	window     time.Duration
	max        int
	maxEntries int
	pruneEvery int
	calls      int
	hits       map[string]int
	windowAt   map[string]time.Time
}

const (
	defaultMaxEntries = 10_000
	defaultPruneEvery = 64
)

// NewRateLimiter returns a limiter allowing up to `max` requests per `window`
// per client IP address.
func NewRateLimiter(max int, window time.Duration) *RateLimiter {
	return NewRateLimiterWithMaxEntries(max, window, defaultMaxEntries)
}

// NewRateLimiterWithMaxEntries is like NewRateLimiter but caps the number of
// distinct keys tracked. Tests use a small cap to exercise memory bounding.
func NewRateLimiterWithMaxEntries(max int, window time.Duration, maxEntries int) *RateLimiter {
	return &RateLimiter{
		window:     window,
		max:        max,
		maxEntries: maxEntries,
		pruneEvery: defaultPruneEvery,
		hits:       make(map[string]int),
		windowAt:   make(map[string]time.Time),
	}
}

// Handler returns a gin handler that enforces the limit and returns 429 when
// the limit is exceeded.
func (rl *RateLimiter) Handler() gin.HandlerFunc {
	return func(c *gin.Context) {
		if !rl.AllowKey(c.ClientIP()) {
			c.AbortWithStatusJSON(http.StatusTooManyRequests, gin.H{
				"error": "Too many requests. Please try again later.",
			})
			return
		}

		c.Next()
	}
}

// AllowKey records one hit for key and reports whether the request is within
// the configured limit. Expired windows are pruned periodically and the total
// number of tracked keys is capped at maxEntries.
func (rl *RateLimiter) AllowKey(key string) bool {
	rl.mu.Lock()
	defer rl.mu.Unlock()

	now := time.Now()
	rl.calls++
	if rl.calls%rl.pruneEvery == 0 {
		rl.pruneLocked(now)
	}

	if start, ok := rl.windowAt[key]; !ok || now.Sub(start) >= rl.window {
		// Cap memory: never start tracking a new key once the map is full.
		if _, exists := rl.hits[key]; !exists && len(rl.hits) >= rl.maxEntries {
			return false
		}
		rl.hits[key] = 0
		rl.windowAt[key] = now
	}
	rl.hits[key]++
	return rl.hits[key] <= rl.max
}

// Reset clears all tracked keys. Intended for test isolation.
func (rl *RateLimiter) Reset() {
	rl.mu.Lock()
	rl.hits = make(map[string]int)
	rl.windowAt = make(map[string]time.Time)
	rl.calls = 0
	rl.mu.Unlock()
}

// pruneLocked removes every window that has already elapsed. Callers must hold
// rl.mu.
func (rl *RateLimiter) pruneLocked(now time.Time) {
	for key, start := range rl.windowAt {
		if now.Sub(start) >= rl.window {
			delete(rl.hits, key)
			delete(rl.windowAt, key)
		}
	}
}
