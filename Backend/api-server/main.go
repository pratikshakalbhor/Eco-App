package main

import (
	"ecochain-backend/config"
	"ecochain-backend/routes"
	"fmt"
	"log"
	"net/netip"
	"os"
	"strings"
	"time"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	"github.com/joho/godotenv"
)

func validateJWTConfig() error {
	if len(os.Getenv("JWT_SECRET")) < 32 {
		return fmt.Errorf("JWT_SECRET must be at least 32 characters (generate with: openssl rand -hex 32)")
	}
	return nil
}

// configureGinMode sets Gin's runtime mode from GIN_MODE (without hardcoding
// release or debug) so release deployments omit debug route listings.
func configureGinMode() string {
	switch strings.ToLower(strings.TrimSpace(os.Getenv("GIN_MODE"))) {
	case gin.ReleaseMode:
		gin.SetMode(gin.ReleaseMode)
	case gin.TestMode:
		gin.SetMode(gin.TestMode)
	default:
		gin.SetMode(gin.DebugMode)
	}
	return gin.Mode()
}

// validateCookieConfig refuses to start when cross-site cookies (SameSite=None)
// are configured without COOKIE_SECURE=true, because browsers reject non-Secure
// SameSite=None cookies.
func validateCookieConfig() error {
	if strings.EqualFold(strings.TrimSpace(os.Getenv("COOKIE_SAMESITE")), "none") {
		if !strings.EqualFold(strings.TrimSpace(os.Getenv("COOKIE_SECURE")), "true") {
			return fmt.Errorf("COOKIE_SAMESITE=None requires COOKIE_SECURE=true (browsers reject cross-site cookies without Secure)")
		}
	}
	return nil
}

// checkLocalhostCORSWarning returns a startup warning when CORS_ORIGINS includes
// localhost while COOKIE_SECURE=true, because http://localhost drops Secure cookies.
func checkLocalhostCORSWarning() string {
	if strings.EqualFold(strings.TrimSpace(os.Getenv("COOKIE_SECURE")), "true") &&
		strings.Contains(strings.ToLower(os.Getenv("CORS_ORIGINS")), "localhost") {
		return "WARNING: CORS_ORIGINS contains localhost while COOKIE_SECURE=true; browsers on http://localhost will reject Secure session cookies"
	}
	return ""
}

func formatSIWEConfigLog() string {
	domain := strings.TrimSpace(os.Getenv("SIWE_DOMAIN"))
	uri := strings.TrimSpace(os.Getenv("SIWE_URI"))
	chainID := strings.TrimSpace(os.Getenv("CHAIN_ID"))
	if uri == "" {
		uri = "(unset: any valid http/https URI allowed)"
	}
	return fmt.Sprintf("[SIWE] Effective config: SIWE_DOMAIN=%q SIWE_URI=%q CHAIN_ID=%q", domain, uri, chainID)
}

func configureTrustedProxies(r *gin.Engine) error {
	raw := strings.TrimSpace(os.Getenv("TRUSTED_PROXIES"))
	if raw == "" {
		return r.SetTrustedProxies(nil)
	}
	var proxies []string
	for _, part := range strings.Split(raw, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		if _, err := netip.ParsePrefix(part); err != nil {
			if _, addrErr := netip.ParseAddr(part); addrErr != nil {
				return fmt.Errorf("invalid TRUSTED_PROXIES entry %q: %w", part, err)
			}
		}
		proxies = append(proxies, part)
	}
	return r.SetTrustedProxies(proxies)
}

func main() {
	// Load environment variables
	if err := godotenv.Load(); err != nil {
		log.Println("Error loading .env file, using system env")
	}

	// Set Gin mode before creating the router so release builds suppress
	// [GIN-debug] route-listing logs.
	configureGinMode()

	log.Println(formatSIWEConfigLog())

	// Refuse to start with a weak signing secret. JWT_SECRET protects every
	// session cookie; a short secret is trivially brute-forced.
	if err := validateJWTConfig(); err != nil {
		log.Fatal(err)
	}

	// Cross-site cookies (SameSite=None) require Secure=true; catch invalid
	// configurations at startup instead of failing silently in browsers.
	if err := validateCookieConfig(); err != nil {
		log.Fatal(err)
	}
	if warn := checkLocalhostCORSWarning(); warn != "" {
		log.Println(warn)
	}

	// Initialize Database
	config.InitDB()

	// Initialize Gin Router
	r := gin.Default()

	// Trusted proxies: only the listed CIDRs/IPs are honored for X-Forwarded-For.
	// Default (unset): r.SetTrustedProxies(nil) disables all proxy trust so
	// c.ClientIP() always uses the direct connection address and spoofed headers
	// are ignored.
	if err := configureTrustedProxies(r); err != nil {
		log.Fatal(err)
	}

	// Configure CORS
	//
	// Origins are read from CORS_ORIGINS (comma-separated) so each
	// environment can specify its own allowlist. Local development hosts are
	// included by default. NEVER use "*" here because authenticated requests
	// carry credentials (Authorization header / cookies).
	allowedOrigins := []string{"http://localhost:5173", "http://localhost:3000"}
	if extra := os.Getenv("CORS_ORIGINS"); extra != "" {
		for _, o := range strings.Split(extra, ",") {
			o = strings.TrimSpace(o)
			if o != "" && o != "*" {
				allowedOrigins = append(allowedOrigins, o)
			}
		}
	}

	r.Use(cors.New(cors.Config{
		AllowOrigins:     allowedOrigins,
		AllowMethods:     []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowHeaders:     []string{"Origin", "Content-Type", "Accept", "Authorization"},
		ExposeHeaders:    []string{"Content-Length"},
		AllowCredentials: true,
		MaxAge:           12 * time.Hour,
	}))

	// Setup Routes
	routes.SetupRoutes(r)

	// Start Server
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	log.Printf("EcoChain Backend running on http://0.0.0.0:%s", port)
	r.Run("0.0.0.0:" + port)
}
