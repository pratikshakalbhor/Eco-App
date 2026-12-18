package controllers

import (
	"bytes"
	"crypto/ecdsa"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"ecochain-backend/middleware"
	"ecochain-backend/models"

	"github.com/ethereum/go-ethereum/accounts"
	"github.com/ethereum/go-ethereum/common/hexutil"
	"github.com/ethereum/go-ethereum/crypto"
	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// siweDefaults are the values the test server is configured with
// (see controllers_test.go setupTestEnv).
const (
	siweDomain = "localhost"
	siweURI    = "http://localhost:8080"
	siweChain  = "11155111"
)

// ─────────────────────────────────────────────────
// Wallet nonce → SIWE signature → JWT flow
// ─────────────────────────────────────────────────

func newSigner(t *testing.T) (*ecdsa.PrivateKey, string) {
	t.Helper()
	key, err := crypto.GenerateKey()
	if err != nil {
		t.Fatal("failed to generate key:", err)
	}
	return key, strings.ToLower(crypto.PubkeyToAddress(key.PublicKey).Hex())
}

// signSiwe signs an arbitrary message with the EIP-191 prefix, mirroring
// ethers.js signMessage().
func signSiwe(t *testing.T, key *ecdsa.PrivateKey, message string) string {
	t.Helper()
	hash := accounts.TextHash([]byte(message))
	sig, err := crypto.Sign(hash, key)
	if err != nil {
		t.Fatal("failed to sign message:", err)
	}
	return hexutil.Encode(sig)
}

// buildSiweMessage assembles an EIP-4361 sign-in message.
func buildSiweMessage(address, nonce string, issuedAt, expiration time.Time) string {
	return strings.Join([]string{
		siweDomain + " wants you to sign in with your Ethereum account:",
		address,
		"",
		"URI: " + siweURI,
		"Version: 1",
		"Chain ID: " + siweChain,
		"Nonce: " + nonce,
		"Issued At: " + issuedAt.UTC().Format(time.RFC3339),
		"Expiration Time: " + expiration.UTC().Format(time.RFC3339),
	}, "\n")
}

func authRouter() *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.POST("/api/auth/verify", VerifySignature)
	return r
}

func postVerify(t *testing.T, r *gin.Engine, address, signature, message string) *httptest.ResponseRecorder {
	t.Helper()
	body, _ := json.Marshal(map[string]string{"address": address, "signature": signature, "message": message})
	w := httptest.NewRecorder()
	req, _ := http.NewRequest("POST", "/api/auth/verify", bytes.NewBuffer(body))
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w, req)
	return w
}

func createUserWithNonce(t *testing.T, db *gorm.DB, wallet, nonce string) models.User {
	t.Helper()
	expiresAt := time.Now().Add(5 * time.Minute)
	user := models.User{
		ID:             uuid.New(),
		WalletAddress:  wallet,
		Role:           "user",
		Nonce:          nonce,
		NonceExpiresAt: &expiresAt,
	}
	if err := db.Create(&user).Error; err != nil {
		t.Fatal("failed to create user:", err)
	}
	return user
}

func TestVerifySignature_ValidSignatureIssuesJWTAndClearsNonce(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)
	key, addr := newSigner(t)
	issuedAt := time.Now().Add(-time.Minute)
	expiration := issuedAt.Add(10 * time.Minute)
	user := createUserWithNonce(t, db, addr, "nonce-one")
	message := buildSiweMessage(addr, user.Nonce, issuedAt, expiration)

	w := postVerify(t, authRouter(), addr, signSiwe(t, key, message), message)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 for a valid signature, got %d: %s", w.Code, w.Body.String())
	}
	var response struct {
		Token string      `json:"token"`
		User  models.User `json:"user"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil {
		t.Fatal("failed to decode response:", err)
	}
	if response.Token != "" {
		t.Error("expected no JWT in the body (it is delivered by cookie only)")
	}
	if response.User.ID != user.ID {
		t.Errorf("expected user %s, got %s", user.ID, response.User.ID)
	}
	if w.Header().Get("Set-Cookie") == "" {
		t.Fatal("expected a session cookie to be set")
	}

	var reloaded models.User
	db.First(&reloaded, "id = ?", user.ID)
	if reloaded.Nonce != "" {
		t.Errorf("expected the nonce to be cleared after use, got %q", reloaded.Nonce)
	}
}

func TestVerifySignature_ReplayedNonceIsRejected(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)
	key, addr := newSigner(t)
	issuedAt := time.Now().Add(-time.Minute)
	expiration := issuedAt.Add(10 * time.Minute)
	user := createUserWithNonce(t, db, addr, "nonce-replay")
	message := buildSiweMessage(addr, user.Nonce, issuedAt, expiration)
	signature := signSiwe(t, key, message)
	r := authRouter()

	first := postVerify(t, r, addr, signature, message)
	if first.Code != http.StatusOK {
		t.Fatalf("expected the first login to succeed, got %d: %s", first.Code, first.Body.String())
	}

	second := postVerify(t, r, addr, signature, message)
	if second.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for a reused nonce, got %d: %s", second.Code, second.Body.String())
	}
	if !strings.Contains(second.Body.String(), "Nonce expired") {
		t.Errorf("expected a nonce-expiry error, got %s", second.Body.String())
	}
}

func TestVerifySignature_MissingNonceIsRejected(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)
	key, addr := newSigner(t)
	// No nonce was ever requested for this user (or it already expired/used).
	createUserWithNonce(t, db, addr, "")
	issuedAt := time.Now()
	expiration := issuedAt.Add(10 * time.Minute)
	message := buildSiweMessage(addr, "anything", issuedAt, expiration)

	w := postVerify(t, authRouter(), addr, signSiwe(t, key, message), message)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for a missing nonce, got %d: %s", w.Code, w.Body.String())
	}
	if !strings.Contains(w.Body.String(), "Nonce expired or missing") {
		t.Errorf("expected an explicit nonce error, got %s", w.Body.String())
	}
}

func TestVerifySignature_ExpiredSIWEMessageIsRejected(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)
	key, addr := newSigner(t)
	expiredAt := time.Now().Add(-10 * time.Minute)
	user := createUserWithNonce(t, db, addr, "nonce-expired-msg")
	message := buildSiweMessage(addr, user.Nonce, expiredAt.Add(-time.Hour), expiredAt)

	w := postVerify(t, authRouter(), addr, signSiwe(t, key, message), message)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for an expired SIWE message, got %d: %s", w.Code, w.Body.String())
	}
}

func TestVerifySignature_WrongDomainIsRejected(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)
	key, addr := newSigner(t)
	issuedAt := time.Now()
	expiration := issuedAt.Add(10 * time.Minute)
	user := createUserWithNonce(t, db, addr, "nonce-domain")
	// Tamper with the domain line.
	badDomain := "evil.example wants you to sign in with your Ethereum account:\n" + addr + "\n\nURI: " + siweURI + "\nVersion: 1\nChain ID: " + siweChain + "\nNonce: " + user.Nonce + "\nIssued At: " + issuedAt.UTC().Format(time.RFC3339) + "\nExpiration Time: " + expiration.UTC().Format(time.RFC3339)

	w := postVerify(t, authRouter(), addr, signSiwe(t, key, badDomain), badDomain)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for a wrong domain, got %d: %s", w.Code, w.Body.String())
	}
}

func TestVerifySignature_WrongChainIDIsRejected(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)
	key, addr := newSigner(t)
	issuedAt := time.Now()
	expiration := issuedAt.Add(10 * time.Minute)
	user := createUserWithNonce(t, db, addr, "nonce-chain")
	badChain := siweDomain + " wants you to sign in with your Ethereum account:\n" + addr + "\n\nURI: " + siweURI + "\nVersion: 1\nChain ID: 999\nNonce: " + user.Nonce + "\nIssued At: " + issuedAt.UTC().Format(time.RFC3339) + "\nExpiration Time: " + expiration.UTC().Format(time.RFC3339)

	w := postVerify(t, authRouter(), addr, signSiwe(t, key, badChain), badChain)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for a wrong chain ID, got %d: %s", w.Code, w.Body.String())
	}
}

func TestVerifySignature_BadSignatureHexIsRejected(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)
	_, addr := newSigner(t)
	issuedAt := time.Now()
	expiration := issuedAt.Add(10 * time.Minute)
	user := createUserWithNonce(t, db, addr, "nonce-bad-hex")
	message := buildSiweMessage(addr, user.Nonce, issuedAt, expiration)

	w := postVerify(t, authRouter(), addr, "0xnot-hex", message)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for a malformed signature, got %d: %s", w.Code, w.Body.String())
	}
}

func TestVerifySignature_WrongSignatureLengthIsRejected(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)
	_, addr := newSigner(t)
	issuedAt := time.Now()
	expiration := issuedAt.Add(10 * time.Minute)
	user := createUserWithNonce(t, db, addr, "nonce-short")
	message := buildSiweMessage(addr, user.Nonce, issuedAt, expiration)

	w := postVerify(t, authRouter(), addr, "0x1234", message)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for a short signature, got %d: %s", w.Code, w.Body.String())
	}
}

func TestVerifySignature_SignedByAnotherWalletIsRejected(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)
	_, victimAddr := newSigner(t)
	attackerKey, _ := newSigner(t)
	issuedAt := time.Now()
	expiration := issuedAt.Add(10 * time.Minute)
	user := createUserWithNonce(t, db, victimAddr, "nonce-attacker")
	message := buildSiweMessage(victimAddr, user.Nonce, issuedAt, expiration)

	// The attacker signs the victim's challenge with their own key.
	w := postVerify(t, authRouter(), victimAddr, signSiwe(t, attackerKey, message), message)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 when another wallet signs, got %d: %s", w.Code, w.Body.String())
	}
}

func TestVerifySignature_SignatureForDifferentMessageIsRejected(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)
	key, addr := newSigner(t)
	issuedAt := time.Now()
	expiration := issuedAt.Add(10 * time.Minute)
	user := createUserWithNonce(t, db, addr, "nonce-real")
	message := buildSiweMessage(addr, user.Nonce, issuedAt, expiration)

	// Signature is over a different message than the one posted.
	w := postVerify(t, authRouter(), addr, signSiwe(t, key, "nonce-other"), message)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for a signature over another message, got %d: %s", w.Code, w.Body.String())
	}
}

func TestVerifySignature_EmptyJWTSecretFailsClosed(t *testing.T) {
	db := setupTestDB(t)
	key, addr := newSigner(t)
	issuedAt := time.Now()
	expiration := issuedAt.Add(10 * time.Minute)
	user := createUserWithNonce(t, db, addr, "nonce-secret")
	message := buildSiweMessage(addr, user.Nonce, issuedAt, expiration)

	// A server with no JWT_SECRET must never sign a token.
	os.Setenv("JWT_SECRET", "")
	defer os.Setenv("JWT_SECRET", testSecret)

	w := postVerify(t, authRouter(), addr, signSiwe(t, key, message), message)
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500 with an empty JWT_SECRET, got %d: %s", w.Code, w.Body.String())
	}
}

func TestVerifySignature_MalformedAddressIsRejected(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)
	key, addr := newSigner(t)
	issuedAt := time.Now()
	expiration := issuedAt.Add(10 * time.Minute)
	user := createUserWithNonce(t, db, addr, "nonce-malformed")
	message := buildSiweMessage(addr, user.Nonce, issuedAt, expiration)

	// Address in the body does not match a valid Ethereum address.
	w := postVerify(t, authRouter(), "not-an-address", signSiwe(t, key, message), message)
	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for a malformed address, got %d: %s", w.Code, w.Body.String())
	}

	// Address in the body does not match the message address.
	w = postVerify(t, authRouter(), addr, signSiwe(t, key, message), buildSiweMessage("0xdeadbeef", user.Nonce, issuedAt, expiration))
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 when body and message addresses differ, got %d: %s", w.Code, w.Body.String())
	}
}

func TestGetNonce_RejectsMalformedAddressAndCreatesNoRows(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)
	r := gin.New()
	r.GET("/api/auth/nonce", GetNonce)

	for _, bad := range []string{"", "not-an-address", "0x1234", "0xGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGG", "0x1234' OR '1'='1"} {
		req, _ := http.NewRequest("GET", "/api/auth/nonce?address="+bad, nil)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 for malformed address %q, got %d: %s", bad, w.Code, w.Body.String())
		}
	}

	var count int64
	db.Model(&models.User{}).Count(&count)
	if count != 0 {
		t.Fatalf("expected 0 user rows created for malformed addresses, got %d", count)
	}
}

func TestGetNonce_RateLimitsPerAddressWithoutOverwritingPendingNonce(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)
	r := gin.New()
	r.GET("/api/auth/nonce", GetNonce)

	addr := "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	req1, _ := http.NewRequest("GET", "/api/auth/nonce?address="+addr, nil)
	req1.RemoteAddr = "10.0.0.1:1234"
	w1 := httptest.NewRecorder()
	r.ServeHTTP(w1, req1)
	if w1.Code != http.StatusOK {
		t.Fatalf("expected 200 on first nonce request, got %d: %s", w1.Code, w1.Body.String())
	}

	var user models.User
	db.Where("wallet_address = ?", addr).First(&user)
	originalNonce := user.Nonce

	// A second request for the same address from a different IP must be rate
	// limited and must NOT overwrite the pending nonce.
	req2, _ := http.NewRequest("GET", "/api/auth/nonce?address="+addr, nil)
	req2.RemoteAddr = "10.0.0.2:5678"
	w2 := httptest.NewRecorder()
	r.ServeHTTP(w2, req2)
	if w2.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 when rotating pending nonce too quickly, got %d: %s", w2.Code, w2.Body.String())
	}

	var reloaded models.User
	db.Where("wallet_address = ?", addr).First(&reloaded)
	if reloaded.Nonce != originalNonce {
		t.Fatalf("expected pending nonce %q to remain intact, got %q", originalNonce, reloaded.Nonce)
	}
}

func TestGetNonce_RateLimitsPerIP(t *testing.T) {
	setupTestEnv(t)
	setupTestDB(t)
	r := gin.New()
	r.GET("/api/auth/nonce", GetNonce)

	for i := 1; i <= 20; i++ {
		addr := fmt.Sprintf("0x%040x", i)
		req, _ := http.NewRequest("GET", "/api/auth/nonce?address="+addr, nil)
		req.RemoteAddr = "10.0.0.9:1111"
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			t.Fatalf("request %d expected 200, got %d: %s", i, w.Code, w.Body.String())
		}
	}

	addr21 := fmt.Sprintf("0x%040x", 21)
	req21, _ := http.NewRequest("GET", "/api/auth/nonce?address="+addr21, nil)
	req21.RemoteAddr = "10.0.0.9:1111"
	w21 := httptest.NewRecorder()
	r.ServeHTTP(w21, req21)
	if w21.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 on 21st request from same IP, got %d: %s", w21.Code, w21.Body.String())
	}
}

func TestVerifySignature_ExpiredNonceIsRejected(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)
	key, addr := newSigner(t)
	past := time.Now().Add(-1 * time.Minute)
	user := models.User{
		ID:             uuid.New(),
		WalletAddress:  addr,
		Role:           "user",
		Nonce:          "nonce-db-expired",
		NonceExpiresAt: &past,
	}
	if err := db.Create(&user).Error; err != nil {
		t.Fatal("failed to create user:", err)
	}

	issuedAt := time.Now().Add(-10 * time.Second)
	expiration := time.Now().Add(10 * time.Minute)
	message := buildSiweMessage(addr, user.Nonce, issuedAt, expiration)

	w := postVerify(t, authRouter(), addr, signSiwe(t, key, message), message)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for an expired DB nonce, got %d: %s", w.Code, w.Body.String())
	}
}

func TestVerifySignature_ConcurrentConsumeOnlyOneSucceeds(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)
	key, addr := newSigner(t)
	user := createUserWithNonce(t, db, addr, "nonce-concurrent")
	issuedAt := time.Now().Add(-10 * time.Second)
	expiration := time.Now().Add(10 * time.Minute)
	message := buildSiweMessage(addr, user.Nonce, issuedAt, expiration)
	sig := signSiwe(t, key, message)
	r := authRouter()

	const workers = 16
	var wg sync.WaitGroup
	start := make(chan struct{})
	codes := make(chan int, workers)

	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			w := postVerify(t, r, addr, sig, message)
			codes <- w.Code
		}()
	}

	close(start)
	wg.Wait()
	close(codes)

	okCount := 0
	unauthCount := 0
	for code := range codes {
		switch code {
		case http.StatusOK:
			okCount++
		case http.StatusUnauthorized:
			unauthCount++
		default:
			t.Fatalf("unexpected status code in concurrent nonce consume: %d", code)
		}
	}
	if okCount != 1 {
		t.Fatalf("expected exactly 1 request to consume nonce, got %d successes and %d 401s", okCount, unauthCount)
	}
	var reloaded models.User
	db.First(&reloaded, "id = ?", user.ID)
	if reloaded.Nonce != "" {
		t.Errorf("expected the nonce to be cleared after consume, got %q", reloaded.Nonce)
	}
}

func TestVerifySignature_ShortJWTSecretFailsClosed(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)
	key, addr := newSigner(t)
	issuedAt := time.Now().Add(-10 * time.Second)
	expiration := time.Now().Add(10 * time.Minute)
	user := createUserWithNonce(t, db, addr, "nonce-short-secret")
	message := buildSiweMessage(addr, user.Nonce, issuedAt, expiration)

	t.Setenv("JWT_SECRET", "too-short")
	w := postVerify(t, authRouter(), addr, signSiwe(t, key, message), message)
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500 for short JWT_SECRET, got %d: %s", w.Code, w.Body.String())
	}
}

func TestVerifySignature_SIWEWithoutSIWEURIEnvVar(t *testing.T) {
	setupTestEnv(t)
	t.Setenv("SIWE_URI", "")
	db := setupTestDB(t)
	key, addr := newSigner(t)
	user := createUserWithNonce(t, db, addr, "nonce-no-uri-env")
	issuedAt := time.Now().Add(-10 * time.Second)
	expiration := time.Now().Add(10 * time.Minute)
	message := buildSiweMessage(addr, user.Nonce, issuedAt, expiration)

	w := postVerify(t, authRouter(), addr, signSiwe(t, key, message), message)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 when SIWE_URI is unset and message URI is valid, got %d: %s", w.Code, w.Body.String())
	}
}

func TestVerifySignature_JWTExpiryIsOneHour(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)
	key, addr := newSigner(t)
	user := createUserWithNonce(t, db, addr, "nonce-1h-exp")
	issuedAt := time.Now().Add(-10 * time.Second)
	expiration := time.Now().Add(10 * time.Minute)
	message := buildSiweMessage(addr, user.Nonce, issuedAt, expiration)

	w := postVerify(t, authRouter(), addr, signSiwe(t, key, message), message)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}

	var tokenStr string
	for _, c := range w.Result().Cookies() {
		if c.Name == "eco_token" {
			tokenStr = c.Value
		}
	}
	if tokenStr == "" {
		t.Fatal("expected eco_token cookie")
	}

	parsed, err := jwt.Parse(tokenStr, func(token *jwt.Token) (interface{}, error) {
		return []byte(testSecret), nil
	})
	if err != nil || !parsed.Valid {
		t.Fatalf("failed to parse issued JWT: %v", err)
	}
	claims := parsed.Claims.(jwt.MapClaims)
	expUnix := int64(claims["exp"].(float64))
	ttl := time.Until(time.Unix(expUnix, 0))
	if ttl < 59*time.Minute || ttl > 61*time.Minute {
		t.Fatalf("expected ~1 hour JWT TTL, got %v", ttl)
	}
}

func TestLogout_ClearsCookieWithPolicy(t *testing.T) {
	setupTestEnv(t)
	r := gin.New()
	r.POST("/api/auth/logout", Logout)

	req, _ := http.NewRequest("POST", "/api/auth/logout", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", w.Code)
	}
	setCookie := w.Header().Get("Set-Cookie")
	for _, flag := range []string{"eco_token=;", "HttpOnly", "Secure", "SameSite=Strict"} {
		if !strings.Contains(setCookie, flag) {
			t.Errorf("expected %q in logout Set-Cookie %q", flag, setCookie)
		}
	}
}

func TestUpdateUserRole_InvalidatesRoleCacheImmediately(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)
	middleware.ClearRoleCacheForTest()

	verifier := createTestUser(t, db, "0xverifierdemote", "verifier")
	admin := createTestUser(t, db, "0xadmindemote", "admin")

	r := gin.New()
	verifierGroup := r.Group("/v")
	verifierGroup.Use(middleware.AuthMiddleware(), middleware.RoleMiddleware("verifier", "admin"))
	verifierGroup.GET("/check", func(c *gin.Context) { c.Status(http.StatusOK) })

	adminGroup := r.Group("/a")
	adminGroup.Use(middleware.AuthMiddleware(), middleware.RoleMiddleware("admin"))
	adminGroup.PUT("/users/:id/role", UpdateUserRole)

	verifierToken := makeToken(verifier.ID.String(), verifier.WalletAddress, "verifier")
	adminToken := makeToken(admin.ID.String(), admin.WalletAddress, "admin")

	// Step 1: Verifier can access verifier route (populates role cache).
	req1, _ := http.NewRequest("GET", "/v/check", nil)
	req1.Header.Set("Authorization", "Bearer "+verifierToken)
	w1 := httptest.NewRecorder()
	r.ServeHTTP(w1, req1)
	if w1.Code != http.StatusOK {
		t.Fatalf("expected 200 before demotion, got %d", w1.Code)
	}

	// Step 2: Admin demotes verifier -> user via API.
	w2 := httptest.NewRecorder()
	body, _ := json.Marshal(map[string]string{"role": "user"})
	req2, _ := http.NewRequest("PUT", "/a/users/"+verifier.ID.String()+"/role", bytes.NewBuffer(body))
	req2.Header.Set("Authorization", "Bearer "+adminToken)
	req2.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w2, req2)
	if w2.Code != http.StatusOK {
		t.Fatalf("expected 200 on role demotion, got %d: %s", w2.Code, w2.Body.String())
	}

	// Step 3: Very next request by the demoted user MUST fail with 403.
	req3, _ := http.NewRequest("GET", "/v/check", nil)
	req3.Header.Set("Authorization", "Bearer "+verifierToken)
	w3 := httptest.NewRecorder()
	r.ServeHTTP(w3, req3)
	if w3.Code != http.StatusForbidden {
		t.Fatalf("expected 403 immediately after role demotion, got %d", w3.Code)
	}
}

func TestVerifySignature_ErrorCodesAndSafeLogging(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)
	key, addr := newSigner(t)
	_, otherAddr := newSigner(t)

	// Capture log output and restore on exit.
	var logBuf bytes.Buffer
	prevOut := log.Writer()
	log.SetOutput(&logBuf)
	t.Cleanup(func() { log.SetOutput(prevOut) })

	issuedAt := time.Now().Add(-time.Minute)
	expiration := issuedAt.Add(10 * time.Minute)
	nonce := "secret-nonce-value-9911"
	createUserWithNonce(t, db, addr, nonce)

	buildMsg := func(domain, msgAddr, uri, chainID, msgNonce string, iat, exp time.Time) string {
		return strings.Join([]string{
			domain + " wants you to sign in with your Ethereum account:",
			msgAddr,
			"",
			"URI: " + uri,
			"Version: 1",
			"Chain ID: " + chainID,
			"Nonce: " + msgNonce,
			"Issued At: " + iat.UTC().Format(time.RFC3339),
			"Expiration Time: " + exp.UTC().Format(time.RFC3339),
		}, "\n")
	}

	cases := []struct {
		name         string
		expectedCode string
		makePayload  func() (string, string, string)
	}{
		{
			name:         "domain_mismatch",
			expectedCode: "domain_mismatch",
			makePayload: func() (string, string, string) {
				msg := buildMsg("wrong.example", addr, siweURI, siweChain, nonce, issuedAt, expiration)
				return addr, signSiwe(t, key, msg), msg
			},
		},
		{
			name:         "chain_id_mismatch",
			expectedCode: "chain_id_mismatch",
			makePayload: func() (string, string, string) {
				msg := buildMsg(siweDomain, addr, siweURI, "1", nonce, issuedAt, expiration)
				return addr, signSiwe(t, key, msg), msg
			},
		},
		{
			name:         "uri_mismatch",
			expectedCode: "uri_mismatch",
			makePayload: func() (string, string, string) {
				msg := buildMsg(siweDomain, addr, "https://wrong.example", siweChain, nonce, issuedAt, expiration)
				return addr, signSiwe(t, key, msg), msg
			},
		},
		{
			name:         "message_expired",
			expectedCode: "message_expired",
			makePayload: func() (string, string, string) {
				past := time.Now().Add(-10 * time.Minute)
				msg := buildMsg(siweDomain, addr, siweURI, siweChain, nonce, past.Add(-time.Hour), past)
				return addr, signSiwe(t, key, msg), msg
			},
		},
		{
			name:         "nonce_invalid_or_expired",
			expectedCode: "nonce_invalid_or_expired",
			makePayload: func() (string, string, string) {
				msg := buildMsg(siweDomain, addr, siweURI, siweChain, "wrong-nonce-value", issuedAt, expiration)
				return addr, signSiwe(t, key, msg), msg
			},
		},
		{
			name:         "address_mismatch",
			expectedCode: "address_mismatch",
			makePayload: func() (string, string, string) {
				msg := buildMsg(siweDomain, otherAddr, siweURI, siweChain, nonce, issuedAt, expiration)
				return addr, signSiwe(t, key, msg), msg
			},
		},
		{
			name:         "signature_invalid",
			expectedCode: "signature_invalid",
			makePayload: func() (string, string, string) {
				msg := buildMsg(siweDomain, addr, siweURI, siweChain, nonce, issuedAt, expiration)
				otherKey, _ := newSigner(t)
				return addr, signSiwe(t, otherKey, msg), msg
			},
		},
	}

	r := authRouter()
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			logBuf.Reset()
			reqAddr, sig, msg := tc.makePayload()
			w := postVerify(t, r, reqAddr, sig, msg)
			if w.Code != http.StatusUnauthorized {
				t.Fatalf("expected 401, got %d: %s", w.Code, w.Body.String())
			}

			var resp struct {
				Code  string `json:"code"`
				Error string `json:"error"`
			}
			if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
				t.Fatalf("failed to decode JSON error response: %v", err)
			}
			if resp.Code != tc.expectedCode {
				t.Fatalf("expected code %q, got %q (body: %s)", tc.expectedCode, resp.Code, w.Body.String())
			}
			if resp.Error == "" {
				t.Fatalf("expected non-empty error message")
			}

			logged := logBuf.String()
			if !strings.Contains(logged, "code="+tc.expectedCode) {
				t.Errorf("expected log to contain code=%s, got %q", tc.expectedCode, logged)
			}
			for _, secret := range []string{sig, nonce, "wrong-nonce-value", "wants you to sign in"} {
				if strings.Contains(logged, secret) {
					t.Errorf("log leaked sensitive value %q: %q", secret, logged)
				}
			}
		})
	}
}

func TestVerifySignature_SIWEURIComparesByOrigin(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)
	key, addr := newSigner(t)

	var logBuf bytes.Buffer
	prevOut := log.Writer()
	log.SetOutput(&logBuf)
	t.Cleanup(func() { log.SetOutput(prevOut) })

	buildWithURI := func(uri, nonce string) string {
		issuedAt := time.Now().Add(-time.Minute)
		expiration := issuedAt.Add(10 * time.Minute)
		return strings.Join([]string{
			siweDomain + " wants you to sign in with your Ethereum account:",
			addr,
			"",
			"URI: " + uri,
			"Version: 1",
			"Chain ID: " + siweChain,
			"Nonce: " + nonce,
			"Issued At: " + issuedAt.UTC().Format(time.RFC3339),
			"Expiration Time: " + expiration.UTC().Format(time.RFC3339),
		}, "\n")
	}

	r := authRouter()

	accepted := []struct {
		name    string
		envURI  string
		msgURI  string
		nonceID string
	}{
		{"exact_origin", "http://localhost:5173", "http://localhost:5173", "nonce-ori-1"},
		{"trailing_slash_on_msg", "http://localhost:5173", "http://localhost:5173/", "nonce-ori-2"},
		{"trailing_slash_on_env", "http://localhost:5173/", "http://localhost:5173", "nonce-ori-3"},
		{"path_on_same_origin", "http://localhost:5173", "http://localhost:5173/login?next=/dashboard", "nonce-ori-4"},
	}

	for _, tc := range accepted {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("SIWE_URI", tc.envURI)
			db.Where("wallet_address = ?", addr).Delete(&models.User{})
			user := createUserWithNonce(t, db, addr, tc.nonceID)
			msg := buildWithURI(tc.msgURI, user.Nonce)
			w := postVerify(t, r, addr, signSiwe(t, key, msg), msg)
			if w.Code != http.StatusOK {
				t.Fatalf("expected 200 for env=%q msg=%q, got %d: %s", tc.envURI, tc.msgURI, w.Code, w.Body.String())
			}
		})
	}

	rejected := []struct {
		name           string
		msgURI         string
		expectedLogged string
	}{
		{"different_host", "http://127.0.0.1:5173", `received_origin="http://127.0.0.1:5173"`},
		{"different_port", "http://localhost:3000", `received_origin="http://localhost:3000"`},
		{"different_scheme", "https://localhost:5173", `received_origin="https://localhost:5173"`},
	}

	t.Setenv("SIWE_URI", "http://localhost:5173")
	for i, tc := range rejected {
		t.Run(tc.name, func(t *testing.T) {
			logBuf.Reset()
			db.Where("wallet_address = ?", addr).Delete(&models.User{})
			nonce := fmt.Sprintf("nonce-ori-rej-%d", i)
			user := createUserWithNonce(t, db, addr, nonce)
			msg := buildWithURI(tc.msgURI, user.Nonce)
			sig := signSiwe(t, key, msg)
			w := postVerify(t, r, addr, sig, msg)
			if w.Code != http.StatusUnauthorized {
				t.Fatalf("expected 401 for %s (%q), got %d: %s", tc.name, tc.msgURI, w.Code, w.Body.String())
			}
			var resp struct {
				Code string `json:"code"`
			}
			if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
				t.Fatalf("decode response: %v", err)
			}
			if resp.Code != "uri_mismatch" {
				t.Fatalf("expected code=uri_mismatch, got %q", resp.Code)
			}
			logged := logBuf.String()
			for _, want := range []string{`code=uri_mismatch`, `expected_origin="http://localhost:5173"`, tc.expectedLogged} {
				if !strings.Contains(logged, want) {
					t.Errorf("expected log to contain %s, got %q", want, logged)
				}
			}
			for _, secret := range []string{nonce, sig} {
				if strings.Contains(logged, secret) {
					t.Errorf("log leaked %q: %q", secret, logged)
				}
			}
		})
	}
}

