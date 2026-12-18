package middleware

import (
	"fmt"
	"log"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"ecochain-backend/config"
	"ecochain-backend/models"
	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// AuthMiddleware validates the session JWT on protected routes.
//
// The token is read from the httpOnly eco_token cookie first, falling back to
// the Authorization: Bearer header for non-browser clients. Invalid, expired,
// malformed, or missing JWTs ALWAYS return 401 — the middleware never opens a
// request in a "failed open" state.
//
// The role is read from the database on every authenticated request (cached
// for at most 60 seconds) instead of trusting the JWT claim, so a role
// demotion takes effect on the next request. On success the JWT is re-signed
// with a fresh one-hour expiry and re-issued as a cookie (sliding session).
func AuthMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		tokenString, ok := tokenFromRequest(c)
		if !ok {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Authorization required"})
			c.Abort()
			return
		}

		jwtSecret := os.Getenv("JWT_SECRET")
		if len(jwtSecret) < 32 {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "JWT_SECRET not configured"})
			c.Abort()
			return
		}

		token, err := jwt.Parse(tokenString, func(token *jwt.Token) (interface{}, error) {
			// Restrict to HS256 only — prevents algorithm-confusion attacks
			if token.Method.Alg() != jwt.SigningMethodHS256.Alg() {
				return nil, fmt.Errorf("unexpected signing method: %s", token.Method.Alg())
			}
			return []byte(jwtSecret), nil
		}, jwt.WithValidMethods([]string{"HS256"}))

		if err != nil || !token.Valid {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Invalid or expired token"})
			c.Abort()
			return
		}

		claims, ok := token.Claims.(jwt.MapClaims)
		if !ok {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Invalid token claims"})
			c.Abort()
			return
		}

		userIDRaw, hasUserID := claims["user_id"]
		userID, okStr := userIDRaw.(string)
		if !hasUserID || !okStr || userID == "" {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Token missing user_id"})
			c.Abort()
			return
		}

		// Role comes from the database (cached ≤60s), never from the JWT claim.
		role, err := resolveRole(userID)
		if err != nil {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "User not found"})
			c.Abort()
			return
		}

		walletAddress, _ := claims["wallet_address"].(string)

		c.Set("userID", userID)
		c.Set("walletAddress", walletAddress)
		c.Set("role", role)

		// Refresh through re-signing: issue a fresh one-hour JWT on every
		// authenticated request so the session slides with activity.
		now := time.Now()
		refreshed := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
			"user_id":        userID,
			"wallet_address": walletAddress,
			"role":           role,
			"exp":            now.Add(time.Hour).Unix(),
		})
		refreshedString, err := refreshed.SignedString([]byte(jwtSecret))
		if err != nil {
			log.Printf("[AuthMiddleware] JWT signing error: %v", err)
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to refresh session"})
			c.Abort()
			return
		}
		SetAuthCookie(c, refreshedString)

		c.Next()
	}
}

func tokenFromRequest(c *gin.Context) (string, bool) {
	if cookie, err := c.Request.Cookie("eco_token"); err == nil && cookie.Value != "" {
		return cookie.Value, true
	}

	authHeader := c.GetHeader("Authorization")
	parts := strings.Split(authHeader, " ")
	if len(parts) == 2 && parts[0] == "Bearer" && parts[1] != "" {
		return parts[1], true
	}
	return "", false
}

// CurrentUser returns the caller's user id, role, and whether a valid session
// was found, reading the eco_token cookie (or Bearer header). Unlike
// AuthMiddleware it never aborts: public endpoints use it to decide whether to
// reveal full-precision data to the owner, a verifier or an admin.
func CurrentUser(c *gin.Context) (userID string, role string, ok bool) {
	tokenString, present := tokenFromRequest(c)
	if !present {
		return "", "", false
	}
	jwtSecret := os.Getenv("JWT_SECRET")
	if len(jwtSecret) < 32 {
		return "", "", false
	}
	token, err := jwt.Parse(tokenString, func(token *jwt.Token) (interface{}, error) {
		if token.Method.Alg() != jwt.SigningMethodHS256.Alg() {
			return nil, fmt.Errorf("unexpected signing method: %s", token.Method.Alg())
		}
		return []byte(jwtSecret), nil
	}, jwt.WithValidMethods([]string{"HS256"}))
	if err != nil || !token.Valid {
		return "", "", false
	}
	claims, ok := token.Claims.(jwt.MapClaims)
	if !ok {
		return "", "", false
	}
	userID = fmt.Sprintf("%v", claims["user_id"])
	role, err = resolveRole(userID)
	if err != nil {
		return userID, "", false
	}
	return userID, role, true
}

// roleCacheEntry is a cached role with a hard expiry (≤60 seconds).
type roleCacheEntry struct {
	role      string
	validUntil time.Time
}

var (
	roleCacheMu   sync.Mutex
	roleCache     = map[string]roleCacheEntry{}
	roleCacheTTL  = 60 * time.Second
)

// resolveRole returns the user's role from the database, using a short-lived
// cache. A cache entry is never trusted beyond roleCacheTTL, so a role
// demotion takes effect on the next request after the cache expires (or is
// cleared).
func resolveRole(userID string) (string, error) {
	now := time.Now()

	roleCacheMu.Lock()
	entry, ok := roleCache[userID]
	if ok && now.Before(entry.validUntil) {
		role := entry.role
		roleCacheMu.Unlock()
		return role, nil
	}
	roleCacheMu.Unlock()

	if _, err := uuid.Parse(userID); err != nil {
		return "", gorm.ErrRecordNotFound
	}

	var user models.User
	if err := config.DB.First(&user, "id = ?", userID).Error; err != nil {
		return "", err
	}

	roleCacheMu.Lock()
	roleCache[userID] = roleCacheEntry{role: user.Role, validUntil: now.Add(roleCacheTTL)}
	roleCacheMu.Unlock()
	return user.Role, nil
}

// InvalidateRoleCache removes a single user's cached role so an administrative
// role change takes effect on the very next request in this process.
func InvalidateRoleCache(userID string) {
	roleCacheMu.Lock()
	delete(roleCache, userID)
	roleCacheMu.Unlock()
}

// ClearRoleCacheForTest removes all cached roles. Tests in this package use it
// to force a fresh database read on the next request.
func ClearRoleCacheForTest() {
	roleCacheMu.Lock()
	roleCache = map[string]roleCacheEntry{}
	roleCacheMu.Unlock()
}

// cookiePolicy resolves the session cookie's Secure and SameSite attributes
// from COOKIE_SECURE (default true; "false" or "0" disables it for local HTTP)
// and COOKIE_SAMESITE (Strict, Lax, None; default Strict). When SameSite is
// None, Secure is forced true regardless of COOKIE_SECURE because browsers
// reject SameSite=None cookies without Secure.
func cookiePolicy() (bool, http.SameSite) {
	secure := true
	switch strings.ToLower(strings.TrimSpace(os.Getenv("COOKIE_SECURE"))) {
	case "false", "0":
		secure = false
	}

	sameSite := http.SameSiteStrictMode
	switch strings.ToLower(strings.TrimSpace(os.Getenv("COOKIE_SAMESITE"))) {
	case "lax":
		sameSite = http.SameSiteLaxMode
	case "none":
		sameSite = http.SameSiteNoneMode
		secure = true
	case "", "strict":
		sameSite = http.SameSiteStrictMode
	default:
		log.Printf("[Auth] WARNING: unrecognized COOKIE_SAMESITE value, defaulting to Strict")
		sameSite = http.SameSiteStrictMode
	}

	return secure, sameSite
}

// SetAuthCookie issues the session JWT as an httpOnly cookie configured with
// cookiePolicy() so it is never readable by JavaScript.
func SetAuthCookie(c *gin.Context, token string) {
	secure, sameSite := cookiePolicy()
	http.SetCookie(c.Writer, &http.Cookie{
		Name:     "eco_token",
		Value:    token,
		Path:     "/",
		MaxAge:   3600, // 1 hour, matching the JWT expiry
		Secure:   secure,
		HttpOnly: true,
		SameSite: sameSite,
	})
}

// ClearAuthCookie expires the eco_token cookie using the same attributes.
func ClearAuthCookie(c *gin.Context) {
	secure, sameSite := cookiePolicy()
	http.SetCookie(c.Writer, &http.Cookie{
		Name:     "eco_token",
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		Secure:   secure,
		HttpOnly: true,
		SameSite: sameSite,
	})
}
