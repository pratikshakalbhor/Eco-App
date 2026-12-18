package controllers

import (
	"crypto/rand"
	"ecochain-backend/config"
	"ecochain-backend/middleware"
	"ecochain-backend/models"
	"encoding/hex"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
	"time"

	"github.com/ethereum/go-ethereum/accounts"
	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/common/hexutil"
	"github.com/ethereum/go-ethereum/crypto"
	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// walletAddressRE validates a checksummed-or-lowercase Ethereum address.
var walletAddressRE = regexp.MustCompile(`^0x[0-9a-fA-F]{40}$`)

// nonceIPLimiter and nonceAddrLimiter bound nonce generation per IP and per
// wallet address separately so an attacker cannot flood user creation from one
// IP or overwrite a victim's pending nonce from another IP.
var (
	nonceIPLimiter   = middleware.NewRateLimiter(20, time.Minute)
	nonceAddrLimiter = middleware.NewRateLimiter(1, 30*time.Second)
)

// ResetNonceLimitersForTest clears the in-memory GetNonce rate limiters so
// unit tests stay isolated from each other.
func ResetNonceLimitersForTest() {
	nonceIPLimiter.Reset()
	nonceAddrLimiter.Reset()
}

// validAddress reports whether s is a well-formed Ethereum address.
func validAddress(s string) bool {
	return walletAddressRE.MatchString(s)
}

// GetNonce returns a new nonce for a given wallet address.
//
// The address is validated before any DB access, so arbitrary strings never
// create user rows. Requests are rate-limited both per client IP and per
// target address so an attacker cannot overwrite another address's pending
// nonce.
func GetNonce(c *gin.Context) {
	walletAddress := strings.ToLower(strings.TrimSpace(c.Query("address")))
	if !validAddress(walletAddress) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid wallet address format"})
		return
	}

	if !nonceIPLimiter.AllowKey(c.ClientIP()) || !nonceAddrLimiter.AllowKey(walletAddress) {
		c.JSON(http.StatusTooManyRequests, gin.H{"error": "Too many nonce requests. Please wait before requesting another."})
		return
	}

	nonceBytes := make([]byte, 16)
	if _, err := rand.Read(nonceBytes); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to generate nonce"})
		return
	}
	nonceStr := hex.EncodeToString(nonceBytes)
	now := time.Now()
	expiresAt := now.Add(5 * time.Minute)

	var user models.User
	err := config.DB.Where("wallet_address = ?", walletAddress).First(&user).Error

	if errors.Is(err, gorm.ErrRecordNotFound) {
		// Create new user
		user = models.User{
			ID:             uuid.New(),
			WalletAddress:  walletAddress,
			Nonce:          nonceStr,
			NonceExpiresAt: &expiresAt,
			Role:           "user",
		}
		if err := config.DB.Create(&user).Error; err != nil {
			log.Printf("[GetNonce] ERROR creating user: %v", err)
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to create user"})
			return
		}
	} else if err != nil {
		log.Printf("[GetNonce] ERROR querying user: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch user"})
		return
	} else {
		// Update nonce and expiry only — avoid overwriting other fields.
		if err := config.DB.Model(&models.User{}).Where("id = ?", user.ID).Updates(map[string]any{
			"nonce":            nonceStr,
			"nonce_expires_at": expiresAt,
		}).Error; err != nil {
			log.Printf("[GetNonce] ERROR updating nonce: %v", err)
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to update nonce"})
			return
		}
	}

	c.JSON(http.StatusOK, gin.H{"nonce": nonceStr})
}

// siweMessage holds the parsed fields of an EIP-4361 sign-in message.
type siweMessage struct {
	Domain      string
	Address     string
	URI         string
	Version     string
	ChainID     string
	Nonce       string
	IssuedAt    string
	Expiration  string
	Raw         string
}

// parseSiweMessage splits an EIP-4361 message into its fields.
//
// Expected shape:
//
//	<domain> wants you to sign in with your Ethereum account:
//	<address>
//
//	URI: <uri>
//	Version: 1
//	Chain ID: <chain-id>
//	Nonce: <nonce>
//	Issued At: <rfc3339>
//	Expiration Time: <rfc3339>
func parseSiweMessage(msg string) (siweMessage, bool) {
	var s siweMessage
	s.Raw = msg
	lines := strings.Split(strings.ReplaceAll(msg, "\r\n", "\n"), "\n")
	if len(lines) < 8 {
		return s, false
	}

	prefix := " wants you to sign in with your Ethereum account:"
	if !strings.HasSuffix(lines[0], prefix) {
		return s, false
	}
	s.Domain = strings.TrimSpace(strings.TrimSuffix(lines[0], prefix))
	s.Address = strings.ToLower(strings.TrimSpace(lines[1]))
	if len(lines[2]) != 0 {
		return s, false
	}

	for _, line := range lines[3:] {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		kv := strings.SplitN(line, ":", 2)
		if len(kv) != 2 {
			continue
		}
		key := strings.TrimSpace(kv[0])
		value := strings.TrimSpace(kv[1])
		switch key {
		case "URI":
			s.URI = value
		case "Version":
			s.Version = value
		case "Chain ID":
			s.ChainID = value
		case "Nonce":
			s.Nonce = value
		case "Issued At":
			s.IssuedAt = value
		case "Expiration Time":
			s.Expiration = value
		}
	}
	if s.Domain == "" || s.Address == "" || s.URI == "" || s.Version == "" || s.ChainID == "" || s.Nonce == "" || s.IssuedAt == "" || s.Expiration == "" {
		return s, false
	}
	return s, true
}

// extractOrigin parses rawURI and returns its canonical "scheme://host[:port]"
// origin (lowercased, no userinfo, no path, no trailing slash). Only http and
// https URLs with a non-empty hostname are accepted.
func extractOrigin(rawURI string) (string, bool) {
	parsed, err := url.Parse(strings.TrimSpace(rawURI))
	if err != nil || parsed.User != nil {
		return "", false
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", false
	}
	if parsed.Hostname() == "" || parsed.Host == "" {
		return "", false
	}
	return scheme + "://" + strings.ToLower(parsed.Host), true
}

// rejectVerify logs only the machine-readable failure code and any safe
// caller-provided diagnostic detail (never signatures, nonces, messages, or
// addresses) and writes a 401 JSON response containing code and error.
func rejectVerify(c *gin.Context, code, message string, detail ...string) {
	if len(detail) > 0 && detail[0] != "" {
		log.Printf("[VerifySignature] rejected: code=%s %s", code, detail[0])
	} else {
		log.Printf("[VerifySignature] rejected: code=%s", code)
	}
	c.JSON(http.StatusUnauthorized, gin.H{
		"code":  code,
		"error": message,
	})
}

// VerifySignature checks a SIWE-style signed message and issues a session JWT.
//
// The frontend signs an EIP-4361 message (domain, URI, chain ID, nonce,
// issued-at, expiration-time). The server verifies the domain and chain ID
// against config, rejects expired messages, and only accepts nonces it issued
// itself. The nonce is consumed atomically: only one concurrent request can
// succeed. On success the JWT (1-hour lifetime) is set as an httpOnly cookie
// and never returned in the response body.
func VerifySignature(c *gin.Context) {
	var input struct {
		WalletAddress string `json:"address" binding:"required"`
		Signature     string `json:"signature" binding:"required"`
		Message       string `json:"message" binding:"required"`
	}

	if err := c.ShouldBindJSON(&input); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request body"})
		return
	}

	input.WalletAddress = strings.ToLower(strings.TrimSpace(input.WalletAddress))
	if !validAddress(input.WalletAddress) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid wallet address format"})
		return
	}

	jwtSecret := os.Getenv("JWT_SECRET")
	if len(jwtSecret) < 32 {
		// Never sign with an empty or weak secret.
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Server misconfigured"})
		return
	}

	siweDomain := strings.TrimSpace(os.Getenv("SIWE_DOMAIN"))
	siweURI := strings.TrimSpace(os.Getenv("SIWE_URI"))
	siweChainID := strings.TrimSpace(os.Getenv("CHAIN_ID"))
	if siweDomain == "" || siweChainID == "" {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Server misconfigured"})
		return
	}

	var user models.User
	if err := config.DB.Where("wallet_address = ?", input.WalletAddress).First(&user).Error; err != nil {
		rejectVerify(c, "nonce_invalid_or_expired", "Nonce expired or missing. Please request a new nonce.")
		return
	}

	now := time.Now()
	if user.Nonce == "" || user.NonceExpiresAt == nil || !user.NonceExpiresAt.After(now) {
		// Never distinguish "no nonce requested" from "nonce already consumed":
		// both mean the caller must request a fresh nonce.
		rejectVerify(c, "nonce_invalid_or_expired", "Nonce expired or missing. Please request a new nonce.")
		return
	}

	msg, ok := parseSiweMessage(input.Message)
	if !ok || msg.Version != "1" {
		rejectVerify(c, "message_invalid", "Invalid sign-in message format.")
		return
	}
	if !strings.EqualFold(msg.Domain, siweDomain) {
		rejectVerify(c, "domain_mismatch", "Sign-in domain does not match server configuration.")
		return
	}
	if !validAddress(msg.Address) || msg.Address != input.WalletAddress {
		rejectVerify(c, "address_mismatch", "Sign-in message address does not match wallet address.")
		return
	}
	if msg.ChainID != siweChainID {
		rejectVerify(c, "chain_id_mismatch", "Sign-in chain ID does not match expected network.")
		return
	}
	if msg.Nonce != user.Nonce {
		rejectVerify(c, "nonce_invalid_or_expired", "Nonce expired or missing. Please request a new nonce.")
		return
	}

	if siweURI != "" {
		expectedOrigin, ok := extractOrigin(siweURI)
		if !ok {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Server misconfigured"})
			return
		}
		receivedOrigin, ok := extractOrigin(msg.URI)
		if !ok || receivedOrigin != expectedOrigin {
			if !ok {
				receivedOrigin = "(invalid)"
			}
			rejectVerify(
				c,
				"uri_mismatch",
				"Sign-in URI does not match server configuration.",
				fmt.Sprintf("expected_origin=%q received_origin=%q", expectedOrigin, receivedOrigin),
			)
			return
		}
	} else if _, ok := extractOrigin(msg.URI); !ok {
		rejectVerify(
			c,
			"uri_mismatch",
			"Sign-in URI is invalid.",
			`expected_origin="(any http/https origin)" received_origin="(invalid)"`,
		)
		return
	}

	issuedAt, err := time.Parse(time.RFC3339, msg.IssuedAt)
	if err != nil || issuedAt.IsZero() || issuedAt.After(now.Add(5*time.Minute)) {
		rejectVerify(c, "message_expired", "Sign-in message timestamp is invalid or expired.")
		return
	}

	expiration, err := time.Parse(time.RFC3339, msg.Expiration)
	if err != nil || expiration.IsZero() || !expiration.After(now) || !expiration.After(issuedAt) {
		rejectVerify(c, "message_expired", "Sign-in message has expired. Please try again.")
		return
	}

	recoveredAddr, err := recoverAddress(input.Signature, input.Message)
	if err != nil || recoveredAddr != input.WalletAddress {
		rejectVerify(c, "signature_invalid", "Wallet signature is invalid.")
		return
	}

	// Consume the nonce atomically: only one request can succeed, and an
	// expired nonce never matches.
	result := config.DB.Model(&models.User{}).
		Where("id = ? AND nonce = ? AND nonce_expires_at > ?", user.ID, user.Nonce, now).
		Updates(map[string]any{
			"nonce":            "",
			"nonce_expires_at": nil,
		})
	if result.Error != nil {
		log.Printf("[VerifySignature] ERROR consuming nonce: %v", result.Error)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to consume nonce"})
		return
	}
	if result.RowsAffected == 0 {
		rejectVerify(c, "nonce_invalid_or_expired", "Nonce expired or already consumed.")
		return
	}

	// Issue a short-lived (1 hour) session JWT carried in a cookie only.
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"user_id":        user.ID.String(),
		"wallet_address": user.WalletAddress,
		"role":           user.Role,
		"exp":            now.Add(time.Hour).Unix(),
	})

	tokenString, err := token.SignedString([]byte(jwtSecret))
	if err != nil {
		log.Printf("[VerifySignature] JWT signing error: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to generate token"})
		return
	}

	middleware.SetAuthCookie(c, tokenString)

	c.JSON(http.StatusOK, gin.H{"user": user})
}

// Logout clears the httpOnly session cookie.
func Logout(c *gin.Context) {
	middleware.ClearAuthCookie(c)
	c.JSON(http.StatusOK, gin.H{"message": "logged out"})
}

func GetMe(c *gin.Context) {
	userID, _ := c.Get("userID")
	var user models.User
	if err := config.DB.First(&user, "id = ?", userID).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "User not found"})
		return
	}
	c.JSON(http.StatusOK, user)
}

func GetUserStats(c *gin.Context) {
	userIDString, _ := c.Get("userID")
	userID, _ := uuid.Parse(userIDString.(string))

	var user models.User
	if err := config.DB.First(&user, "id = ?", userID).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "User not found"})
		return
	}

	var totalTrees int64
	config.DB.Model(&models.Tree{}).Where("planter_id = ?", userID).Count(&totalTrees)

	var verifiedTrees int64
	config.DB.Model(&models.Tree{}).Where("planter_id = ? AND status = ?", userID, "VERIFIED").Count(&verifiedTrees)

	var cutTrees int64
	config.DB.Model(&models.Tree{}).Where("planter_id = ? AND (status = ? OR status = ?)", userID, "CUT_REPORTED", "CUT_CONFIRMED").Count(&cutTrees)

	var replacementTrees int64
	var totalDebtTrees int64
	var debts []models.ReplantationDebt
	config.DB.Where("owner_wallet = ?", user.WalletAddress).Find(&debts)

	for _, d := range debts {
		replacementTrees += int64(d.TreesVerified)
		if d.Status != "CLEARED" {
			totalDebtTrees += int64(d.TreesNeeded - d.TreesVerified)
		}
	}

	var totalCredits float64
	config.DB.Model(&models.CarbonCredit{}).Where("user_id = ?", userID).Select("COALESCE(SUM(amount), 0)").Scan(&totalCredits)

	c.JSON(http.StatusOK, gin.H{
		"total_trees":           totalTrees,
		"verified_trees":        verifiedTrees,
		"cut_trees":             cutTrees,
		"replacement_trees":     replacementTrees,
		"environmental_debt":    float64(totalDebtTrees), // returning count as debt for now
		"compensation_required": totalDebtTrees > 0,
		"carbon_credits":        totalCredits,
		"nfts_minted":           verifiedTrees,
		"xp_points":             user.XPPoints,
		"level":                 user.Level,
	})
}

func UpdateUserRole(c *gin.Context) {
	targetUserID := c.Param("id")
	var input struct {
		Role string `json:"role" binding:"required"`
	}

	if err := c.ShouldBindJSON(&input); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	// Validate allowed roles
	allowedRoles := map[string]bool{"user": true, "verifier": true, "admin": true}
	if !allowedRoles[input.Role] {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid role"})
		return
	}

	if err := config.DB.Model(&models.User{}).Where("id = ?", targetUserID).Update("role", input.Role).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to update user role"})
		return
	}

	middleware.InvalidateRoleCache(targetUserID)
	c.JSON(http.StatusOK, gin.H{"message": "Role updated successfully", "new_role": input.Role})
}

// recoverAddress recovers the signer address from an EIP-191 personal_sign signature.
func recoverAddress(sigHex string, message string) (string, error) {
	sig, err := hexutil.Decode(sigHex)
	if err != nil {
		return "", fmt.Errorf("invalid hex signature: %w", err)
	}
	if len(sig) != 65 {
		return "", fmt.Errorf("invalid signature length: got %d, want 65", len(sig))
	}

	// Normalise recovery ID: MetaMask uses 27/28, go-ethereum needs 0/1
	if sig[64] >= 27 {
		sig[64] -= 27
	}

	// accounts.TextHash applies the EIP-191 prefix — mirrors ethers.js hashMessage()
	hash := accounts.TextHash([]byte(message))

	pubKey, err := crypto.SigToPub(hash, sig)
	if err != nil {
		return "", fmt.Errorf("SigToPub failed: %w", err)
	}

	recovered := crypto.PubkeyToAddress(*pubKey)
	// Return lowercase to match our stored/compared format
	return strings.ToLower(common.HexToAddress(recovered.Hex()).Hex()), nil
}
