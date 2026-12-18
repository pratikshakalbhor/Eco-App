package main

import (
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestValidateJWTConfig_RejectsShortSecret(t *testing.T) {
	t.Setenv("JWT_SECRET", "")
	if err := validateJWTConfig(); err == nil {
		t.Fatal("expected error for empty JWT_SECRET")
	}

	t.Setenv("JWT_SECRET", "short-secret-under-32-chars")
	if err := validateJWTConfig(); err == nil {
		t.Fatal("expected error for short JWT_SECRET")
	}

	t.Setenv("JWT_SECRET", "0123456789abcdef0123456789abcdef")
	if err := validateJWTConfig(); err != nil {
		t.Fatalf("expected 32-char JWT_SECRET to pass, got: %v", err)
	}
}

func TestConfigureTrustedProxies(t *testing.T) {
	gin.SetMode(gin.TestMode)

	// Unset TRUSTED_PROXIES calls SetTrustedProxies(nil) so X-Forwarded-For is ignored.
	t.Setenv("TRUSTED_PROXIES", "")
	r := gin.New()
	if err := configureTrustedProxies(r); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	var gotIP string
	r.GET("/ip", func(c *gin.Context) { gotIP = c.ClientIP() })
	req := httptest.NewRequest("GET", "/ip", nil)
	req.RemoteAddr = "198.51.100.10:1234"
	req.Header.Set("X-Forwarded-For", "1.2.3.4")
	r.ServeHTTP(httptest.NewRecorder(), req)
	if gotIP != "198.51.100.10" {
		t.Fatalf("expected direct remote IP 198.51.100.10 when TRUSTED_PROXIES unset, got %q", gotIP)
	}

	// Explicit CIDR trusts X-Forwarded-For from that proxy.
	t.Setenv("TRUSTED_PROXIES", "198.51.100.0/24")
	r2 := gin.New()
	if err := configureTrustedProxies(r2); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	r2.GET("/ip", func(c *gin.Context) { gotIP = c.ClientIP() })
	r2.ServeHTTP(httptest.NewRecorder(), req)
	if gotIP != "1.2.3.4" {
		t.Fatalf("expected forwarded IP 1.2.3.4 from trusted proxy, got %q", gotIP)
	}

	// Invalid entry fails closed.
	t.Setenv("TRUSTED_PROXIES", "not-an-ip-or-cidr")
	if err := configureTrustedProxies(gin.New()); err == nil {
		t.Fatal("expected error for invalid TRUSTED_PROXIES entry")
	}
}

func TestFormatSIWEConfigLog(t *testing.T) {
	t.Setenv("SIWE_DOMAIN", "app.ecochain.example")
	t.Setenv("SIWE_URI", "https://api.ecochain.example")
	t.Setenv("CHAIN_ID", "11155111")

	got := formatSIWEConfigLog()
	for _, want := range []string{
		`SIWE_DOMAIN="app.ecochain.example"`,
		`SIWE_URI="https://api.ecochain.example"`,
		`CHAIN_ID="11155111"`,
	} {
		if !strings.Contains(got, want) {
			t.Fatalf("expected %q in %q", want, got)
		}
	}

	t.Setenv("SIWE_URI", "")
	gotUnset := formatSIWEConfigLog()
	if !strings.Contains(gotUnset, "SIWE_URI=\"(unset: any valid http/https URI allowed)\"") {
		t.Fatalf("expected unset SIWE_URI indicator, got %q", gotUnset)
	}
}
