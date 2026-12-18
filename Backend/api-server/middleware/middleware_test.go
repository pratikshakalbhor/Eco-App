package middleware

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"ecochain-backend/config"
	"ecochain-backend/models"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// testJWTSecret must be at least 32 characters, mirroring the startup
// validation that refuses to start with a short JWT_SECRET.
const testJWTSecret = "test-secret-key-for-unit-tests-0123456789abcdef"

func setupTestEnv(t *testing.T) {
	t.Helper()
	os.Setenv("JWT_SECRET", testJWTSecret)
	gin.SetMode(gin.TestMode)
}

// setupAuthTestDB initializes a throwaway SQLite database for middleware tests
// that exercise role resolution from the database.
func setupAuthTestDB(t *testing.T) {
	t.Helper()
	dsn := fmt.Sprintf("file:%s?journal_mode=WAL&busy_timeout=5000",
		filepath.ToSlash(filepath.Join(t.TempDir(), "ecochain-auth-test.db")))
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{TranslateError: true})
	if err != nil {
		t.Fatal("failed to open test db:", err)
	}
	if err := db.AutoMigrate(&models.User{}); err != nil {
		t.Fatal("failed to automigrate:", err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatal("failed to get sql db:", err)
	}
	t.Cleanup(func() { sqlDB.Close() })
	config.DB = db
	ClearRoleCacheForTest()
}

func createAuthTestUser(t *testing.T, db *gorm.DB, wallet, role string) models.User {
	t.Helper()
	user := models.User{
		ID:            uuid.New(),
		WalletAddress: wallet,
		Role:          role,
	}
	if err := db.Create(&user).Error; err != nil {
		t.Fatal("failed to create test user:", err)
	}
	return user
}

func generateTestToken(userID, walletAddress, role string, exp time.Time) string {
	claims := jwt.MapClaims{
		"user_id":        userID,
		"wallet_address": walletAddress,
		"role":           role,
		"exp":            exp.Unix(),
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	tokenString, _ := token.SignedString([]byte(testJWTSecret))
	return tokenString
}

func performRequest(r *gin.Engine, method, path, authHeader string) *httptest.ResponseRecorder {
	return performRequestWithCookie(r, method, path, authHeader, "")
}

func performRequestWithCookie(r *gin.Engine, method, path, authHeader, cookieValue string) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	req, _ := http.NewRequest(method, path, nil)
	if authHeader != "" {
		req.Header.Set("Authorization", authHeader)
	}
	if cookieValue != "" {
		req.AddCookie(&http.Cookie{Name: "eco_token", Value: cookieValue})
	}
	r.ServeHTTP(w, req)
	return w
}

// ─────────────────────────────────────────────────
// AuthMiddleware Tests
// ─────────────────────────────────────────────────

func TestAuthMiddleware_NoHeader(t *testing.T) {
	setupTestEnv(t)
	r := gin.New()
	r.Use(AuthMiddleware())
	r.GET("/test", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	w := performRequest(r, "GET", "/test", "")
	if w.Code != http.StatusUnauthorized {
		t.Errorf("expected 401, got %d", w.Code)
	}
}

func TestAuthMiddleware_InvalidFormat(t *testing.T) {
	setupTestEnv(t)
	r := gin.New()
	r.Use(AuthMiddleware())
	r.GET("/test", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	w := performRequest(r, "GET", "/test", "InvalidToken")
	if w.Code != http.StatusUnauthorized {
		t.Errorf("expected 401 for invalid format, got %d", w.Code)
	}
}

func TestAuthMiddleware_WrongPrefix(t *testing.T) {
	setupTestEnv(t)
	r := gin.New()
	r.Use(AuthMiddleware())
	r.GET("/test", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	w := performRequest(r, "GET", "/test", "Basic sometoken")
	if w.Code != http.StatusUnauthorized {
		t.Errorf("expected 401 for wrong prefix, got %d", w.Code)
	}
}

func TestAuthMiddleware_ExpiredToken(t *testing.T) {
	setupTestEnv(t)
	r := gin.New()
	r.Use(AuthMiddleware())
	r.GET("/test", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	expiredToken := generateTestToken("user-1", "0xabc", "user", time.Now().Add(-1*time.Hour))
	w := performRequest(r, "GET", "/test", "Bearer "+expiredToken)
	if w.Code != http.StatusUnauthorized {
		t.Errorf("expected 401 for expired token, got %d", w.Code)
	}
}

func TestAuthMiddleware_InvalidSignature(t *testing.T) {
	os.Setenv("JWT_SECRET", testJWTSecret)
	r := gin.New()
	r.Use(AuthMiddleware())
	r.GET("/test", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	// Token signed with a different secret
	claims := jwt.MapClaims{
		"user_id":        "user-1",
		"wallet_address": "0xabc",
		"role":           "user",
		"exp":            time.Now().Add(1 * time.Hour).Unix(),
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	badToken, _ := token.SignedString([]byte("wrong-secret"))

	w := performRequest(r, "GET", "/test", "Bearer "+badToken)
	if w.Code != http.StatusUnauthorized {
		t.Errorf("expected 401 for bad signature, got %d", w.Code)
	}
}

func TestAuthMiddleware_ValidToken(t *testing.T) {
	setupTestEnv(t)
	setupAuthTestDB(t)
	r := gin.New()
	r.Use(AuthMiddleware())
	r.GET("/test", func(c *gin.Context) {
		userID, _ := c.Get("userID")
		role, _ := c.Get("role")
		c.JSON(http.StatusOK, gin.H{
			"user_id": userID,
			"role":    role,
		})
	})

	// The JWT claim says "user" but the database says "verifier": the
	// database must win.
	user := createAuthTestUser(t, config.DB, "0xabcdef", "verifier")
	validToken := generateTestToken(user.ID.String(), "0xabcdef", "user", time.Now().Add(24*time.Hour))
	w := performRequest(r, "GET", "/test", "Bearer "+validToken)

	if w.Code != http.StatusOK {
		t.Errorf("expected 200, got %d: %s", w.Code, w.Body.String())
	}

	body := w.Body.String()
	if !contains(body, user.ID.String()) {
		t.Error("expected userID in response")
	}
	if !contains(body, "verifier") {
		t.Error("expected role from the database, not the JWT claim")
	}
	if strings.Contains(body, "\"role\":\"user\"") || strings.Contains(body, "\"role\": \"user\"") {
		t.Error("JWT claim role must not be trusted over the database role")
	}
}

func TestAuthMiddleware_RoleDemotionTakesEffectNextRequest(t *testing.T) {
	setupTestEnv(t)
	setupAuthTestDB(t)
	r := gin.New()
	r.Use(AuthMiddleware(), RoleMiddleware("verifier", "admin"))
	r.GET("/test", func(c *gin.Context) {
		role, _ := c.Get("role")
		c.JSON(http.StatusOK, gin.H{"role": role})
	})

	user := createAuthTestUser(t, config.DB, "0xdemote", "verifier")
	// Even if the JWT still claims "verifier", the DB role must win.
	token := generateTestToken(user.ID.String(), "0xdemote", "verifier", time.Now().Add(time.Hour))

	w := performRequest(r, "GET", "/test", "Bearer "+token)
	if w.Code != http.StatusOK || !contains(w.Body.String(), "verifier") {
		t.Fatalf("expected 200 with role verifier on the first request, got %d: %s", w.Code, w.Body.String())
	}

	// An administrator demotes the user in the database.
	if err := config.DB.Model(&models.User{}).Where("id = ?", user.ID).Update("role", "user").Error; err != nil {
		t.Fatal("failed to update user role:", err)
	}
	// Clear the short-lived role cache to force the next request to re-read
	// the database (equivalent to waiting out the 60s TTL).
	ClearRoleCacheForTest()

	w = performRequest(r, "GET", "/test", "Bearer "+token)
	if w.Code != http.StatusForbidden {
		t.Fatalf("expected 403 after demotion to user, got %d: %s", w.Code, w.Body.String())
	}
}

func TestAuthMiddleware_CookieFlags(t *testing.T) {
	setupTestEnv(t)
	setupAuthTestDB(t)
	user := createAuthTestUser(t, config.DB, "0xcookie", "user")
	token := generateTestToken(user.ID.String(), "0xcookie", "user", time.Now().Add(time.Hour))

	r := gin.New()
	r.Use(AuthMiddleware())
	r.GET("/test", func(c *gin.Context) { c.Status(http.StatusNoContent) })

	// Default policy: HttpOnly, Secure, SameSite=Strict.
	t.Setenv("COOKIE_SECURE", "")
	t.Setenv("COOKIE_SAMESITE", "")
	w := performRequest(r, "GET", "/test", "Bearer "+token)
	if w.Code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d: %s", w.Code, w.Body.String())
	}
	cookie := w.Header().Get("Set-Cookie")
	for _, flag := range []string{"eco_token=", "HttpOnly", "Secure", "SameSite=Strict"} {
		if !strings.Contains(cookie, flag) {
			t.Errorf("expected cookie flag %q in Set-Cookie %q", flag, cookie)
		}
	}

	// Local HTTP dev: COOKIE_SECURE=false drops Secure when SameSite is Strict or Lax.
	t.Setenv("COOKIE_SECURE", "false")
	t.Setenv("COOKIE_SAMESITE", "Lax")
	w = performRequest(r, "GET", "/test", "Bearer "+token)
	laxCookie := w.Header().Get("Set-Cookie")
	if strings.Contains(laxCookie, "Secure") {
		t.Errorf("expected Secure to be omitted when COOKIE_SECURE=false and SameSite=Lax, got %q", laxCookie)
	}
	if !strings.Contains(laxCookie, "HttpOnly") || !strings.Contains(laxCookie, "SameSite=Lax") {
		t.Errorf("expected HttpOnly and SameSite=Lax in %q", laxCookie)
	}

	// Cross-site cookie: SameSite=None MUST force Secure=true even if COOKIE_SECURE=false.
	t.Setenv("COOKIE_SECURE", "false")
	t.Setenv("COOKIE_SAMESITE", "None")
	w = performRequest(r, "GET", "/test", "Bearer "+token)
	noneCookie := w.Header().Get("Set-Cookie")
	for _, flag := range []string{"HttpOnly", "Secure", "SameSite=None"} {
		if !strings.Contains(noneCookie, flag) {
			t.Errorf("expected %q when COOKIE_SAMESITE=None, got %q", flag, noneCookie)
		}
	}

	// ClearAuthCookie must clear the cookie using the same attributes.
	logoutRouter := gin.New()
	logoutRouter.POST("/auth/logout", func(c *gin.Context) {
		ClearAuthCookie(c)
		c.Status(http.StatusNoContent)
	})
	w = performRequest(logoutRouter, "POST", "/auth/logout", "")
	cleared := w.Header().Get("Set-Cookie")
	if !strings.Contains(cleared, "Max-Age=0") && !strings.Contains(cleared, "Max-Age=-1") {
		t.Errorf("expected logout to clear the cookie, got %q", cleared)
	}
}

func TestAuthMiddleware_EmptyJWTSecretReturns500(t *testing.T) {
	setupTestEnv(t)
	os.Setenv("JWT_SECRET", "")
	defer os.Setenv("JWT_SECRET", testJWTSecret)

	r := gin.New()
	r.Use(AuthMiddleware())
	r.GET("/test", func(c *gin.Context) { c.Status(http.StatusNoContent) })

	w := performRequest(r, "GET", "/test", "Bearer some.token.value")
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500 when JWT_SECRET is empty, got %d: %s", w.Code, w.Body.String())
	}
}

func TestAuthMiddleware_UnknownUserReturns401(t *testing.T) {
	setupTestEnv(t)
	setupAuthTestDB(t)

	r := gin.New()
	r.Use(AuthMiddleware())
	r.GET("/test", func(c *gin.Context) { c.Status(http.StatusNoContent) })

	// Valid signature, but the user id does not exist in the database.
	token := generateTestToken(uuid.New().String(), "0xghost", "user", time.Now().Add(24*time.Hour))
	w := performRequest(r, "GET", "/test", "Bearer "+token)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for a user missing from the database, got %d: %s", w.Code, w.Body.String())
	}
}

func TestAuthMiddleware_CookieConsumed(t *testing.T) {
	setupTestEnv(t)
	setupAuthTestDB(t)
	user := createAuthTestUser(t, config.DB, "0xcookie2", "user")
	token := generateTestToken(user.ID.String(), "0xcookie2", "user", time.Now().Add(24*time.Hour))

	r := gin.New()
	r.Use(AuthMiddleware())
	r.GET("/test", func(c *gin.Context) {
		role, _ := c.Get("role")
		c.JSON(http.StatusOK, gin.H{"role": role})
	})

	// First response sets the cookie.
	w := performRequest(r, "GET", "/test", "Bearer "+token)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}
	cookie := w.Header().Get("Set-Cookie")
	if !strings.Contains(cookie, "HttpOnly") || !strings.Contains(cookie, "SameSite=Strict") {
		t.Fatalf("expected HttpOnly SameSite=Strict cookie, got %q", cookie)
	}

	// Extract the cookie value naively.
	value := ""
	for _, part := range strings.Split(cookie, ";") {
		if strings.HasPrefix(strings.TrimSpace(part), "eco_token=") {
			value = strings.TrimPrefix(strings.TrimSpace(part), "eco_token=")
			break
		}
	}
	if value == "" {
		t.Fatal("no eco_token cookie in Set-Cookie")
	}

	// Second request presents the cookie (no Authorization header) and must be
	// authenticated, with the role read from the database.
	w = performRequestWithCookie(r, "GET", "/test", "", value)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 with cookie auth, got %d: %s", w.Code, w.Body.String())
	}
	if !contains(w.Body.String(), "user") {
		t.Error("expected the database role in response")
	}
}

func curUserFrom(t *testing.T, r *gin.Engine, tokenString string, useCookie bool) (id, role string, ok bool) {
	t.Helper()
	req := httptest.NewRequest("GET", "/test", nil)
	if useCookie {
		req.AddCookie(&http.Cookie{Name: "eco_token", Value: tokenString})
	} else if tokenString != "" {
		req.Header.Set("Authorization", "Bearer "+tokenString)
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	var got struct {
		ID  string `json:"id"`
		Role string `json:"role"`
		Ok  bool   `json:"ok"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatal("failed to decode current-user response:", err)
	}
	return got.ID, got.Role, got.Ok
}

func TestCurrentUser_ValidCookie(t *testing.T) {
	setupTestEnv(t)
	setupAuthTestDB(t)
	user := createAuthTestUser(t, config.DB, "0xcur", "user")
	token := generateTestToken(user.ID.String(), "0xcur", "user", time.Now().Add(24*time.Hour))
	r := gin.New()
	r.GET("/test", func(c *gin.Context) {
		id, role, ok := CurrentUser(c)
		c.JSON(http.StatusOK, gin.H{"id": id, "role": role, "ok": ok})
	})
	id, role, ok := curUserFrom(t, r, token, true)
	if !ok { t.Fatal("expected ok=true for a valid cookie") }
	if id != user.ID.String() { t.Errorf("expected id %s, got %s", user.ID, id) }
	if role != "user" { t.Errorf("expected role user, got %s", role) }
}

func TestCurrentUser_ValidBearer(t *testing.T) {
	setupTestEnv(t)
	setupAuthTestDB(t)
	user := createAuthTestUser(t, config.DB, "0xcur", "verifier")
	token := generateTestToken(user.ID.String(), "0xcur", "user", time.Now().Add(24*time.Hour))
	r := gin.New()
	r.GET("/test", func(c *gin.Context) {
		id, role, ok := CurrentUser(c)
		c.JSON(http.StatusOK, gin.H{"id": id, "role": role, "ok": ok})
	})
	_, role, ok := curUserFrom(t, r, token, false)
	if !ok { t.Fatal("expected ok=true for a valid bearer token") }
	if role != "verifier" { t.Errorf("expected role verifier from DB, got %s", role) }
}

func TestCurrentUser_InvalidOrMissing(t *testing.T) {
	setupTestEnv(t)
	r := gin.New()
	r.GET("/test", func(c *gin.Context) {
		id, role, ok := CurrentUser(c)
		c.JSON(http.StatusOK, gin.H{"id": id, "role": role, "ok": ok})
	})
	// No session at all.
	if _, _, ok := curUserFrom(t, r, "", false); ok { t.Error("expected ok=false with no session") }
	// Invalid token.
	if _, _, ok := curUserFrom(t, r, "not-a-token", false); ok { t.Error("expected ok=false for an invalid token") }
	// Token signed with a different secret.
	bad, _ := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"user_id": "x"}).SignedString([]byte("wrong"))
	if _, _, ok := curUserFrom(t, r, bad, false); ok { t.Error("expected ok=false for a wrong-secret token") }
}

func TestAuthMiddleware_EmptyBearerToken(t *testing.T) {
	setupTestEnv(t)
	r := gin.New()
	r.Use(AuthMiddleware())
	r.GET("/test", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	w := performRequest(r, "GET", "/test", "Bearer ")
	if w.Code != http.StatusUnauthorized {
		t.Errorf("expected 401 for empty bearer token, got %d", w.Code)
	}
}

// ─────────────────────────────────────────────────
// RoleMiddleware Tests
// ─────────────────────────────────────────────────

func performRequestWithContext(r *gin.Engine, method, path string, contextSetup func(c *gin.Context)) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	req, _ := http.NewRequest(method, path, nil)
	r.ServeHTTP(w, req)
	return w
}

func TestRoleMiddleware_NoRoleInContext(t *testing.T) {
	setupTestEnv(t)
	r := gin.New()
	r.Use(RoleMiddleware("admin"))
	r.GET("/test", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	w := performRequest(r, "GET", "/test", "")
	if w.Code != http.StatusForbidden {
		t.Errorf("expected 403 when no role in context, got %d", w.Code)
	}
}

func TestRoleMiddleware_AllowedRole(t *testing.T) {
	setupTestEnv(t)
	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("role", "admin")
		c.Next()
	})
	r.Use(RoleMiddleware("admin", "verifier"))
	r.GET("/test", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	w := performRequest(r, "GET", "/test", "")
	if w.Code != http.StatusOK {
		t.Errorf("expected 200 for allowed role, got %d", w.Code)
	}
}

func TestRoleMiddleware_DeniedRole(t *testing.T) {
	setupTestEnv(t)
	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("role", "user")
		c.Next()
	})
	r.Use(RoleMiddleware("admin", "verifier"))
	r.GET("/test", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	w := performRequest(r, "GET", "/test", "")
	if w.Code != http.StatusForbidden {
		t.Errorf("expected 403 for denied role, got %d", w.Code)
	}

	body := w.Body.String()
	if !contains(body, "insufficient permissions") {
		t.Error("expected 'insufficient permissions' in error response")
	}
}

func TestRoleMiddleware_NonStringRole(t *testing.T) {
	setupTestEnv(t)
	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("role", 12345) // non-string
		c.Next()
	})
	r.Use(RoleMiddleware("admin"))
	r.GET("/test", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	w := performRequest(r, "GET", "/test", "")
	if w.Code != http.StatusForbidden {
		t.Errorf("expected 403 for non-string role, got %d", w.Code)
	}
}

func TestRoleMiddleware_SingleAllowedRole(t *testing.T) {
	setupTestEnv(t)
	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("role", "admin")
		c.Next()
	})
	r.Use(RoleMiddleware("admin"))
	r.GET("/test", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	w := performRequest(r, "GET", "/test", "")
	if w.Code != http.StatusOK {
		t.Errorf("expected 200, got %d", w.Code)
	}
}

// ─────────────────────────────────────────────────
// Integration: Auth + Role chained middleware
// ─────────────────────────────────────────────────

func TestMiddlewareChain_AuthThenRole(t *testing.T) {
	setupTestEnv(t)
	setupAuthTestDB(t)
	r := gin.New()
	r.Use(AuthMiddleware())
	r.Use(RoleMiddleware("admin"))
	r.GET("/admin/test", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	regularUser := createAuthTestUser(t, config.DB, "0xabc", "user")
	adminUser := createAuthTestUser(t, config.DB, "0xadmin", "admin")

	// Non-admin token
	token := generateTestToken(regularUser.ID.String(), "0xabc", "admin", time.Now().Add(1*time.Hour))
	w := performRequest(r, "GET", "/admin/test", "Bearer "+token)
	if w.Code != http.StatusForbidden {
		t.Errorf("expected 403 for non-admin, got %d: %s", w.Code, w.Body.String())
	}

	// Admin token (JWT claim says "user" but the database says "admin")
	adminToken := generateTestToken(adminUser.ID.String(), "0xadmin", "user", time.Now().Add(1*time.Hour))
	w = performRequest(r, "GET", "/admin/test", "Bearer "+adminToken)
	if w.Code != http.StatusOK {
		t.Errorf("expected 200 for admin, got %d: %s", w.Code, w.Body.String())
	}
}

func TestMiddlewareChain_NoAuthThenRole(t *testing.T) {
	setupTestEnv(t)
	r := gin.New()
	r.Use(AuthMiddleware())
	r.Use(RoleMiddleware("admin"))
	r.GET("/admin/test", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	w := performRequest(r, "GET", "/admin/test", "")
	if w.Code != http.StatusUnauthorized {
		t.Errorf("expected 401 without auth, got %d", w.Code)
	}
}

// ─────────────────────────────────────────────────
// RateLimiter Tests
// ─────────────────────────────────────────────────

func TestRateLimiter_AllowsWithinLimit(t *testing.T) {
	rl := NewRateLimiter(3, time.Minute)
	r := gin.New()
	r.Use(rl.Handler())
	r.GET("/test", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	for i := 0; i < 3; i++ {
		w := performRequest(r, "GET", "/test", "")
		if w.Code != http.StatusOK {
			t.Fatalf("request %d: expected 200, got %d", i+1, w.Code)
		}
	}
}

func TestRateLimiter_BlocksAfterLimit(t *testing.T) {
	rl := NewRateLimiter(2, time.Minute)
	r := gin.New()
	r.Use(rl.Handler())
	r.GET("/test", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	performRequest(r, "GET", "/test", "")
	performRequest(r, "GET", "/test", "")

	w := performRequest(r, "GET", "/test", "")
	if w.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 after limit, got %d", w.Code)
	}
}

func TestRateLimiter_ResetsAfterWindow(t *testing.T) {
	rl := NewRateLimiter(1, 50*time.Millisecond)
	r := gin.New()
	r.Use(rl.Handler())
	r.GET("/test", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	performRequest(r, "GET", "/test", "")
	// Second request within window -> blocked
	w := performRequest(r, "GET", "/test", "")
	if w.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 within window, got %d", w.Code)
	}

	// Wait for window to reset
	time.Sleep(80 * time.Millisecond)
	w = performRequest(r, "GET", "/test", "")
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 after window reset, got %d", w.Code)
	}
}

// With no trusted proxies configured, c.ClientIP() falls back to the direct
// connection address, so a spoofed X-Forwarded-For must not split the limit
// across fake addresses.
func TestRateLimiter_IgnoresSpoofedXForwardedFor(t *testing.T) {
	rl := NewRateLimiter(2, time.Minute)
	r := gin.New()
	if err := r.SetTrustedProxies(nil); err != nil {
		t.Fatalf("failed to set trusted proxies: %v", err)
	}
	r.Use(rl.Handler())
	r.GET("/test", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	withXFF := func(addr string) *httptest.ResponseRecorder {
		req, _ := http.NewRequest("GET", "/test", nil)
		req.RemoteAddr = "198.51.100.10:12345"
		req.Header.Set("X-Forwarded-For", addr)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		return w
	}

	if w := withXFF("10.0.0.1"); w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", w.Code)
	}
	if w := withXFF("10.0.0.2"); w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", w.Code)
	}
	w := withXFF("10.0.0.3")
	if w.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 because all requests share the real client IP, got %d", w.Code)
	}
}

// With a sub-nanosecond window every window elapses immediately, which
// exercises the pruning path that keeps the limiter's maps bounded.
func TestRateLimiter_PrunesExpiredWindows(t *testing.T) {
	rl := NewRateLimiter(1000, time.Nanosecond)
	r := gin.New()
	r.Use(rl.Handler())
	r.GET("/test", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	for i := 0; i < 70; i++ {
		w := performRequest(r, "GET", "/test", "")
		if w.Code != http.StatusOK {
			t.Fatalf("request %d: expected 200, got %d", i, w.Code)
		}
	}
}

// pruneLocked removes expired windows; exercise it directly since httptest
// requests all share the same direct connection IP.
func TestRateLimiter_PrunesLockedRemovesExpiredWindows(t *testing.T) {
	rl := NewRateLimiter(1, time.Minute)
	rl.mu.Lock()
	rl.hits["old"] = 1
	rl.windowAt["old"] = time.Now().Add(-2 * time.Minute)
	rl.hits["fresh"] = 1
	rl.windowAt["fresh"] = time.Now()
	rl.pruneLocked(time.Now())
	rl.mu.Unlock()

	if _, ok := rl.hits["old"]; ok {
		t.Error("expected old key to be pruned")
	}
	if _, ok := rl.hits["fresh"]; !ok {
		t.Error("expected fresh key to be kept")
	}
}

// With a tiny key cap, a fourth distinct IP is rejected once the map is full,
// proving the limiter does not grow without bound.
func TestRateLimiter_MemoryCap(t *testing.T) {
	rl := NewRateLimiterWithMaxEntries(1000, time.Minute, 3)
	r := gin.New()
	r.Use(rl.Handler())
	r.GET("/test", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	// Three distinct direct-connection IPs are allowed.
	for _, ip := range []string{"10.0.0.1", "10.0.0.2", "10.0.0.3"} {
		req := httptest.NewRequest("GET", "/test", nil)
		req.RemoteAddr = ip + ":12345"
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200 for %s, got %d", ip, w.Code)
		}
	}
	// A fourth distinct IP is rejected because the key map is at capacity.
	req := httptest.NewRequest("GET", "/test", nil)
	req.RemoteAddr = "10.0.0.4:12345"
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 once the key map is full, got %d", w.Code)
	}
}

// helper
func contains(s, substr string) bool {
	return len(s) > 0 && len(substr) > 0 && len(s) >= len(substr) && (s == substr || len(s) > 0 && containsSubstring(s, substr))
}

func containsSubstring(s, substr string) bool {
	for i := 0; i <= len(s)-len(substr); i++ {
		if s[i:i+len(substr)] == substr {
			return true
		}
	}
	return false
}
