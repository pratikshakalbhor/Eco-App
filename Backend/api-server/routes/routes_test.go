package routes

import (
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"ecochain-backend/config"
	"ecochain-backend/internal/testdb"
	"ecochain-backend/middleware"
	"ecochain-backend/models"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

func TestMain(m *testing.M) {
	code := m.Run()
	testdb.CleanupPackages()
	os.Exit(code)
}

type tableSnapshot struct {
	users        int64
	trees        int64
	credits      int64
	debts        int64
	certs        int64
	listings     int64
	transactions int64
	activities   int64
}

func snapshotDB(db *gorm.DB) tableSnapshot {
	var s tableSnapshot
	db.Model(&models.User{}).Count(&s.users)
	db.Model(&models.Tree{}).Count(&s.trees)
	db.Model(&models.CarbonCredit{}).Count(&s.credits)
	db.Model(&models.ReplantationDebt{}).Count(&s.debts)
	db.Model(&models.RestorationCertificate{}).Count(&s.certs)
	db.Model(&models.MarketplaceListing{}).Count(&s.listings)
	db.Model(&models.MarketplaceTransaction{}).Count(&s.transactions)
	db.Model(&models.ActivityLog{}).Count(&s.activities)
	return s
}

func TestGetRoutes_DoNotMutateState(t *testing.T) {
	const secret = "test-routes-secret-key-0123456789abcdef"
	t.Setenv("JWT_SECRET", secret)
	t.Setenv("PLATFORM_WALLET", "0x0000000000000000000000000000000000000001")
	t.Setenv("ETH_INR_RATE", "320000")
	gin.SetMode(gin.TestMode)

	db := testdb.Open(t, "routes")
	middleware.ClearRoleCacheForTest()

	admin := models.User{
		ID:            uuid.New(),
		WalletAddress: "0x1111111111111111111111111111111111111111",
		Role:          "admin",
		Nonce:         "fixed-nonce",
	}
	if err := db.Create(&admin).Error; err != nil {
		t.Fatal(err)
	}
	tree := models.Tree{
		ID:                   uuid.New(),
		TreeID:               "TREE-ROUTE-1",
		PlanterID:            admin.ID,
		Species:              "oak",
		OwnerWallet:          admin.WalletAddress,
		Latitude:             28.6139,
		Longitude:            77.2090,
		Status:               "VERIFIED",
		CarbonAbsorptionRate: 20,
		PlantedAt:            time.Now().AddDate(-1, 0, 0),
	}
	if err := db.Create(&tree).Error; err != nil {
		t.Fatal(err)
	}
	debt := models.ReplantationDebt{
		ID:             uuid.New(),
		OriginalTreeID: tree.TreeID,
		OwnerWallet:    admin.WalletAddress,
		TreesNeeded:    3,
		Status:         "CLEARED",
	}
	if err := db.Create(&debt).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&models.RestorationCertificate{
		ID:             uuid.New(),
		CertificateID:  "CERT-ROUTE-1",
		DebtID:         debt.ID,
		IssuedTo:       admin.WalletAddress,
		OriginalTreeID: tree.TreeID,
		IssuedAt:       time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&models.MarketplaceListing{
		ID:             uuid.New(),
		SellerWallet:   admin.WalletAddress,
		TreeID:         tree.TreeID,
		Species:        "oak",
		CreditsTotal:   5,
		PricePerCredit: 700,
		Status:         "ACTIVE",
		ExpiresAt:      time.Now().Add(24 * time.Hour),
	}).Error; err != nil {
		t.Fatal(err)
	}

	tok, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"user_id":        admin.ID.String(),
		"wallet_address": admin.WalletAddress,
		"role":           admin.Role,
		"exp":            time.Now().Add(time.Hour).Unix(),
	}).SignedString([]byte(secret))
	if err != nil {
		t.Fatal(err)
	}

	r := gin.New()
	SetupRoutes(r)

	before := snapshotDB(db)

	for _, route := range r.Routes() {
		if route.Method != http.MethodGet {
			continue
		}
		// /api/auth/nonce is the sole unauthenticated pre-login challenge GET
		// route; no authenticated or resource-modifying endpoint uses GET.
		if route.Path == "/api/auth/nonce" {
			continue
		}
		path := strings.ReplaceAll(route.Path, ":id", tree.ID.String())
		if strings.Contains(route.Path, "/debt/") {
			path = strings.ReplaceAll(route.Path, ":id", debt.ID.String())
		}

		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.Header.Set("Authorization", "Bearer "+tok)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code >= 500 {
			t.Fatalf("GET %s returned 5xx (%d): %s", path, w.Code, w.Body.String())
		}
	}

	after := snapshotDB(db)
	if before != after {
		t.Fatalf("GET routes mutated database row counts: before=%+v after=%+v", before, after)
	}
	var reloaded models.User
	db.First(&reloaded, "id = ?", admin.ID)
	if reloaded.Nonce != "fixed-nonce" || reloaded.Role != "admin" {
		t.Fatalf("GET routes mutated user state: %+v", reloaded)
	}
}

func TestHealthz_NoDBNoAuthNoRateLimit(t *testing.T) {
	gin.SetMode(gin.TestMode)
	prevDB := config.DB
	config.DB = nil
	t.Cleanup(func() { config.DB = prevDB })

	r := gin.New()
	SetupRoutes(r)

	for _, method := range []string{http.MethodGet, http.MethodHead} {
		req := httptest.NewRequest(method, "/healthz", nil)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)

		if w.Code != http.StatusOK {
			t.Fatalf("%s /healthz returned %d, want 200: %s", method, w.Code, w.Body.String())
		}
		if method == http.MethodGet && strings.TrimSpace(w.Body.String()) != `{"status":"ok"}` {
			t.Fatalf("GET /healthz body = %q, want %q", w.Body.String(), `{"status":"ok"}`)
		}
	}

	// Verify /healthz is excluded from all route rate limiters by exceeding the
	// tightest limiter threshold (verifyLimiter = 10/min, protectedLimiter = 120/min).
	for i := 0; i < 150; i++ {
		req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
		req.RemoteAddr = "203.0.113.9:43210"
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			t.Fatalf("GET /healthz call %d was blocked with %d (should bypass rate limiters)", i+1, w.Code)
		}
	}
}
