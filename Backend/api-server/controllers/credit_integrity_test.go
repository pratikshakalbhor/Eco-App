package controllers

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"ecochain-backend/config"
	"ecochain-backend/models"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// setupIntegrityRouter builds a router whose auth middleware injects a real
// user id and wallet into the context, mirroring middleware.AuthMiddleware.
func setupIntegrityRouter(userID uuid.UUID, wallet string) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("userID", userID.String())
		c.Set("walletAddress", wallet)
		c.Set("role", "verifier")
		c.Next()
	})
	return r
}

func postJSON(t *testing.T, r *gin.Engine, path string, body map[string]interface{}) *httptest.ResponseRecorder {
	t.Helper()
	raw, _ := json.Marshal(body)
	w := httptest.NewRecorder()
	req, _ := http.NewRequest("POST", path, bytes.NewBuffer(raw))
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w, req)
	return w
}

func countCredits(t *testing.T, db *gorm.DB, treeID uuid.UUID, creditType string) int64 {
	t.Helper()
	var n int64
	db.Model(&models.CarbonCredit{}).
		Where("tree_id = ? AND type = ?", treeID, creditType).
		Count(&n)
	return n
}

// ─────────────────────────────────────────────────
// VerifyTree
// ─────────────────────────────────────────────────

func TestVerifyTree_IssuesCreditsOnce(t *testing.T) {
	setupTestEnv(t)
	t.Setenv("RPC_URL", "") // no chain endpoint configured -> no receipt check
	db := setupTestDB(t)

	planter := createTestUser(t, db, "0xplanter", "user")
	tree := createTestTree(t, db, planter.ID, "PENDING_VERIFICATION", "oak")

	verifierID := uuid.New()
	r := setupIntegrityRouter(verifierID, "0xverifier")
	r.POST("/api/trees/:id/verify", VerifyTree)

	w := postJSON(t, r, "/api/trees/"+tree.ID.String()+"/verify", map[string]interface{}{
		"status": "VERIFIED",
		"notes":  "looks healthy",
	})
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}

	if n := countCredits(t, db, tree.ID, "verification_reward"); n != 1 {
		t.Fatalf("expected exactly 1 credit row, got %d", n)
	}

	var reloaded models.Tree
	db.First(&reloaded, "id = ?", tree.ID)
	if reloaded.Status != "VERIFIED" {
		t.Errorf("expected status VERIFIED, got %s", reloaded.Status)
	}
}

func TestVerifyTree_SecondCallReturns409AndIssuesNoSecondCredit(t *testing.T) {
	setupTestEnv(t)
	t.Setenv("RPC_URL", "")
	db := setupTestDB(t)

	planter := createTestUser(t, db, "0xplanter", "user")
	tree := createTestTree(t, db, planter.ID, "PENDING_VERIFICATION", "oak")

	r := setupIntegrityRouter(uuid.New(), "0xverifier")
	r.POST("/api/trees/:id/verify", VerifyTree)

	first := postJSON(t, r, "/api/trees/"+tree.ID.String()+"/verify", map[string]interface{}{
		"status": "VERIFIED",
	})
	if first.Code != http.StatusOK {
		t.Fatalf("expected 200 on the first verification, got %d: %s", first.Code, first.Body.String())
	}
	if n := countCredits(t, db, tree.ID, "verification_reward"); n != 1 {
		t.Fatalf("expected 1 credit row after the first verification, got %d", n)
	}

	// The second verification must be refused, and must not mint again.
	second := postJSON(t, r, "/api/trees/"+tree.ID.String()+"/verify", map[string]interface{}{
		"status": "VERIFIED",
	})
	if second.Code != http.StatusConflict {
		t.Fatalf("expected 409 for a second verification, got %d: %s", second.Code, second.Body.String())
	}
	if n := countCredits(t, db, tree.ID, "verification_reward"); n != 1 {
		t.Errorf("expected still exactly 1 credit row after the second call, got %d", n)
	}

	// XP must only have been awarded once.
	var planterAfter models.User
	db.First(&planterAfter, "id = ?", planter.ID)
	if planterAfter.XPPoints != 100 {
		t.Errorf("expected 100 XP, got %d", planterAfter.XPPoints)
	}
}

// TestVerifyTree_ConcurrentDoubleCallOnlyOneSucceeds launches multiple
// concurrent VerifyTree calls behind a start barrier. On PostgreSQL,
// lockRow(tx) executes SELECT ... FOR UPDATE so only one goroutine verifies
// the tree and issues credits while the rest receive 409 Conflict.
func TestVerifyTree_ConcurrentDoubleCallOnlyOneSucceeds(t *testing.T) {
	setupTestEnv(t)
	t.Setenv("RPC_URL", "")
	db := setupTestDB(t)

	planter := createTestUser(t, db, "0xplanter", "user")
	tree := createTestTree(t, db, planter.ID, "PENDING_VERIFICATION", "oak")

	r := setupIntegrityRouter(uuid.New(), "0xverifier")
	r.POST("/api/trees/:id/verify", VerifyTree)

	const workers = 8
	var wg sync.WaitGroup
	start := make(chan struct{})
	codes := make(chan int, workers)

	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			w := postJSON(t, r, "/api/trees/"+tree.ID.String()+"/verify", map[string]interface{}{
				"status": "VERIFIED",
			})
			codes <- w.Code
		}()
	}

	close(start)
	wg.Wait()
	close(codes)

	okCount := 0
	conflictCount := 0
	busyCount := 0
	for code := range codes {
		switch code {
		case http.StatusOK:
			okCount++
		case http.StatusConflict:
			conflictCount++
		case http.StatusInternalServerError:
			busyCount++
		default:
			t.Fatalf("unexpected status code in concurrent VerifyTree: %d", code)
		}
	}

	if okCount != 1 {
		t.Fatalf("expected exactly 1 verification to succeed, got ok=%d 409=%d 500=%d", okCount, conflictCount, busyCount)
	}
	if db.Dialector != nil && db.Dialector.Name() == "postgres" && conflictCount != workers-1 {
		t.Fatalf("expected %d 409 conflicts via SELECT FOR UPDATE on Postgres, got 409=%d 500=%d",
			workers-1, conflictCount, busyCount)
	}
	if n := countCredits(t, db, tree.ID, "verification_reward"); n != 1 {
		t.Fatalf("expected exactly 1 credit row, got %d", n)
	}
	var planterAfter models.User
	db.First(&planterAfter, "id = ?", planter.ID)
	if planterAfter.XPPoints != 100 {
		t.Errorf("expected 100 XP, got %d", planterAfter.XPPoints)
	}
}

func TestVerifyTree_RejectsAlreadyVerifiedTree(t *testing.T) {
	setupTestEnv(t)
	t.Setenv("RPC_URL", "")
	db := setupTestDB(t)

	planter := createTestUser(t, db, "0xplanter", "user")
	tree := createTestTree(t, db, planter.ID, "VERIFIED", "oak")

	r := setupIntegrityRouter(uuid.New(), "0xverifier")
	r.POST("/api/trees/:id/verify", VerifyTree)

	w := postJSON(t, r, "/api/trees/"+tree.ID.String()+"/verify", map[string]interface{}{
		"status": "VERIFIED",
	})
	if w.Code != http.StatusConflict {
		t.Fatalf("expected 409 for an already verified tree, got %d: %s", w.Code, w.Body.String())
	}
	if n := countCredits(t, db, tree.ID, "verification_reward"); n != 0 {
		t.Errorf("expected no credit rows, got %d", n)
	}
}

func TestVerifyTree_RequiresTxHashWhenRpcConfigured(t *testing.T) {
	setupTestEnv(t)
	t.Setenv("RPC_URL", "https://example.invalid") // configured, so a tx hash is mandatory
	db := setupTestDB(t)

	planter := createTestUser(t, db, "0xplanter", "user")
	tree := createTestTree(t, db, planter.ID, "PENDING_VERIFICATION", "oak")

	r := setupIntegrityRouter(uuid.New(), "0xverifier")
	r.POST("/api/trees/:id/verify", VerifyTree)

	w := postJSON(t, r, "/api/trees/"+tree.ID.String()+"/verify", map[string]interface{}{
		"status": "VERIFIED",
	})
	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 when tx_hash is missing, got %d: %s", w.Code, w.Body.String())
	}
	if n := countCredits(t, db, tree.ID, "verification_reward"); n != 0 {
		t.Errorf("expected no credit rows, got %d", n)
	}
}

func TestVerifyTree_RejectsUnknownStatus(t *testing.T) {
	setupTestEnv(t)
	t.Setenv("RPC_URL", "")
	db := setupTestDB(t)

	planter := createTestUser(t, db, "0xplanter", "user")
	tree := createTestTree(t, db, planter.ID, "PENDING_VERIFICATION", "oak")

	r := setupIntegrityRouter(uuid.New(), "0xverifier")
	r.POST("/api/trees/:id/verify", VerifyTree)

	w := postJSON(t, r, "/api/trees/"+tree.ID.String()+"/verify", map[string]interface{}{
		"status": "MAYBE",
	})
	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for an unknown status, got %d: %s", w.Code, w.Body.String())
	}
}

// ─────────────────────────────────────────────────
// BurnCarbonCredits
// ─────────────────────────────────────────────────

func seedCredits(t *testing.T, db *gorm.DB, userID uuid.UUID, treeID uuid.UUID, amount float64) {
	t.Helper()
	if err := db.Create(&models.CarbonCredit{
		ID:        uuid.New(),
		UserID:    userID,
		TreeID:    treeID,
		Amount:    amount,
		Type:      "verification_reward",
		Tradeable: true,
		CreatedAt: time.Now(),
	}).Error; err != nil {
		t.Fatal("failed to seed credits:", err)
	}
}

func TestBurnCarbonCredits_Succeeds(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)

	userID := uuid.New()
	planter := createTestUser(t, db, "0xuser", "user")
	tree := createTestTree(t, db, planter.ID, "VERIFIED", "oak")
	seedCredits(t, db, userID, tree.ID, 10)

	r := setupIntegrityRouter(userID, "0xuser")
	r.POST("/api/credits/burn", BurnCarbonCredits)

	w := postJSON(t, r, "/api/credits/burn", map[string]interface{}{
		"amount":  4,
		"tx_hash": "0xburnhash1",
	})
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}

	var net float64
	db.Model(&models.CarbonCredit{}).Where("user_id = ?", userID).
		Select("COALESCE(SUM(amount), 0)").Scan(&net)
	if net != 6 {
		t.Errorf("expected a net ledger balance of 6, got %v", net)
	}
}

func TestBurnCarbonCredits_SameTxHashTwiceReturns409(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)

	userID := uuid.New()
	planter := createTestUser(t, db, "0xuser", "user")
	tree := createTestTree(t, db, planter.ID, "VERIFIED", "oak")
	seedCredits(t, db, userID, tree.ID, 10)

	r := setupIntegrityRouter(userID, "0xuser")
	r.POST("/api/credits/burn", BurnCarbonCredits)

	first := postJSON(t, r, "/api/credits/burn", map[string]interface{}{
		"amount":  4,
		"tx_hash": "0xreplayedburn",
	})
	if first.Code != http.StatusOK {
		t.Fatalf("expected 200 on the first burn, got %d: %s", first.Code, first.Body.String())
	}

	second := postJSON(t, r, "/api/credits/burn", map[string]interface{}{
		"amount":  4,
		"tx_hash": "0xreplayedburn",
	})
	if second.Code != http.StatusConflict {
		t.Fatalf("expected 409 for a replayed tx_hash, got %d: %s", second.Code, second.Body.String())
	}

	// The balance must only have moved once.
	var net float64
	db.Model(&models.CarbonCredit{}).Where("user_id = ?", userID).
		Select("COALESCE(SUM(amount), 0)").Scan(&net)
	if net != 6 {
		t.Errorf("expected a net ledger balance of 6 after one burn, got %v", net)
	}

	var burns int64
	db.Model(&models.CarbonCredit{}).Where("user_id = ? AND type = ?", userID, "burned").Count(&burns)
	if burns != 1 {
		t.Errorf("expected exactly 1 burn row, got %d", burns)
	}
}

func TestBurnCarbonCredits_RejectsBurningMoreThanTheLedgerBalance(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)

	userID := uuid.New()
	planter := createTestUser(t, db, "0xuser", "user")
	tree := createTestTree(t, db, planter.ID, "VERIFIED", "oak")
	seedCredits(t, db, userID, tree.ID, 5)

	r := setupIntegrityRouter(userID, "0xuser")
	r.POST("/api/credits/burn", BurnCarbonCredits)

	w := postJSON(t, r, "/api/credits/burn", map[string]interface{}{
		"amount":  6,
		"tx_hash": "0xtoobig",
	})
	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 when burning more than the balance, got %d: %s", w.Code, w.Body.String())
	}

	var burns int64
	db.Model(&models.CarbonCredit{}).Where("user_id = ? AND type = ?", userID, "burned").Count(&burns)
	if burns != 0 {
		t.Errorf("expected no burn rows, got %d", burns)
	}
}

func TestBurnCarbonCredits_CannotBurnTheSameCreditsTwiceWithDifferentHashes(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)

	userID := uuid.New()
	planter := createTestUser(t, db, "0xuser", "user")
	tree := createTestTree(t, db, planter.ID, "VERIFIED", "oak")
	seedCredits(t, db, userID, tree.ID, 5)

	r := setupIntegrityRouter(userID, "0xuser")
	r.POST("/api/credits/burn", BurnCarbonCredits)

	first := postJSON(t, r, "/api/credits/burn", map[string]interface{}{
		"amount":  5,
		"tx_hash": "0xburnA",
	})
	if first.Code != http.StatusOK {
		t.Fatalf("expected 200 on the first burn, got %d: %s", first.Code, first.Body.String())
	}

	// A different hash must not allow the same credits to be burned again:
	// the balance is derived from the full signed ledger.
	second := postJSON(t, r, "/api/credits/burn", map[string]interface{}{
		"amount":  5,
		"tx_hash": "0xburnB",
	})
	if second.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 when the ledger balance is exhausted, got %d: %s", second.Code, second.Body.String())
	}

	var net float64
	db.Model(&models.CarbonCredit{}).Where("user_id = ?", userID).
		Select("COALESCE(SUM(amount), 0)").Scan(&net)
	if net != 0 {
		t.Errorf("expected a net ledger balance of 0, got %v", net)
	}
}

func TestBurnCarbonCredits_RequiresTxHash(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)

	userID := uuid.New()
	planter := createTestUser(t, db, "0xuser", "user")
	tree := createTestTree(t, db, planter.ID, "VERIFIED", "oak")
	seedCredits(t, db, userID, tree.ID, 5)

	r := setupIntegrityRouter(userID, "0xuser")
	r.POST("/api/credits/burn", BurnCarbonCredits)

	w := postJSON(t, r, "/api/credits/burn", map[string]interface{}{
		"amount": 1,
	})
	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 when tx_hash is missing, got %d: %s", w.Code, w.Body.String())
	}
}

// ─────────────────────────────────────────────────
// Integrity indexes
// ─────────────────────────────────────────────────

func TestIntegrityIndexesAreUniqueAndPresent(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)

	expected := map[string]string{
		"uni_marketplace_transactions_tx_hash": "marketplace_transactions",
		"uni_carbon_credits_tree_id_type":      "carbon_credits",
		"uni_carbon_credits_transaction_hash":  "carbon_credits",
		"uni_replacement_trees_tree_id":        "replacement_trees",
		"uni_trees_blockchain_token_id":        "trees",
	}

	for name, table := range expected {
		sql := config.IndexDefinition(db, name)
		if sql == "" {
			t.Errorf("expected index %s to exist on %s", name, table)
			continue
		}
		if !contains(strings.ToUpper(sql), "UNIQUE") {
			t.Errorf("expected index %s to be UNIQUE, got: %s", name, sql)
		}
	}

	// Regression: the composite index name was once applied only to
	// carbon_credits.type, producing a single-column unique index that allowed
	// one verification_reward per table instead of one per tree.
	carbonIndex := config.IndexDefinition(db, "uni_carbon_credits_tree_id_type")
	if !contains(strings.ToLower(carbonIndex), "tree_id") {
		t.Errorf("the carbon credit uniqueness index must cover tree_id, got: %s", carbonIndex)
	}
}

func TestUniqueConstraintAllowsTheSameCreditTypeForDifferentTrees(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)

	planter := createTestUser(t, db, "0xplanter", "user")
	first := createTestTree(t, db, planter.ID, "VERIFIED", "oak")
	second := createTestTree(t, db, planter.ID, "VERIFIED", "pine")

	for _, tree := range []models.Tree{first, second} {
		if err := db.Create(&models.CarbonCredit{
			ID: uuid.New(), UserID: planter.ID, TreeID: tree.ID, Amount: 1,
			Type: "verification_reward", Tradeable: true, CreatedAt: time.Now(),
		}).Error; err != nil {
			t.Fatalf("expected a credit for tree %s to be accepted: %v", tree.TreeID, err)
		}
	}

	var count int64
	db.Model(&models.CarbonCredit{}).Where("type = ?", "verification_reward").Count(&count)
	if count != 2 {
		t.Errorf("expected 2 verification rewards, got %d", count)
	}
}

func TestUniqueConstraintRejectsTwoCreditsForTheSameTree(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)

	userID := uuid.New()
	planter := createTestUser(t, db, "0xplanter", "user")
	tree := createTestTree(t, db, planter.ID, "PENDING_VERIFICATION", "oak")

	first := models.CarbonCredit{
		ID: uuid.New(), UserID: userID, TreeID: tree.ID, Amount: 1,
		Type: "verification_reward", Tradeable: true, CreatedAt: time.Now(),
	}
	if err := db.Create(&first).Error; err != nil {
		t.Fatalf("failed to create the first credit: %v", err)
	}

	second := first
	second.ID = uuid.New()
	err := db.Create(&second).Error
	if err == nil {
		t.Fatal("expected the database to reject a second credit for the same tree and type")
	}
	if !isUniqueViolation(err) {
		t.Errorf("expected a unique violation, got %v", err)
	}
}

func TestUniqueConstraintRejectsOneTreeClearingTwoDebts(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)

	owner := createTestUser(t, db, "0xsharedplanter", "user")
	origA := createTestTree(t, db, owner.ID, "CUT_CONFIRMED", "oak")
	origB := createTestTree(t, db, owner.ID, "CUT_CONFIRMED", "pine")
	sharedTree := createTestTree(t, db, owner.ID, "VERIFIED", "maple")

	debtA := models.ReplantationDebt{
		ID: uuid.New(), OriginalTreeID: origA.TreeID, OwnerWallet: owner.WalletAddress,
		TreesNeeded: 3, Status: "PENDING", CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}
	debtB := models.ReplantationDebt{
		ID: uuid.New(), OriginalTreeID: origB.TreeID, OwnerWallet: owner.WalletAddress,
		TreesNeeded: 3, Status: "PENDING", CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}
	for _, d := range []*models.ReplantationDebt{&debtA, &debtB} {
		if err := db.Create(d).Error; err != nil {
			t.Fatalf("failed to create parent debt: %v", err)
		}
	}

	link := models.ReplacementTree{
		ID: uuid.New(), DebtID: debtA.ID, TreeID: sharedTree.TreeID, LinkedAt: time.Now(),
	}
	if err := db.Create(&link).Error; err != nil {
		t.Fatalf("failed to create the first replacement link: %v", err)
	}

	other := link
	other.ID = uuid.New()
	other.DebtID = debtB.ID
	err := db.Create(&other).Error
	if err == nil {
		t.Fatal("expected the database to reject the same tree being linked to a second debt")
	}
	if !isUniqueViolation(err) {
		t.Errorf("expected a unique violation, got %v", err)
	}
}

func TestUniqueConstraintRejectsTwoTreesClaimingTheSameOnChainToken(t *testing.T) {
	setupTestEnv(t)
	db := setupTestDB(t)

	planter := createTestUser(t, db, "0xplanter", "user")

	first := createTestTree(t, db, planter.ID, "PENDING_VERIFICATION", "oak")
	db.Model(&models.Tree{}).Where("id = ?", first.ID).Update("blockchain_token_id", "42")

	second := createTestTree(t, db, planter.ID, "PENDING_VERIFICATION", "pine")
	err := db.Model(&models.Tree{}).Where("id = ?", second.ID).Update("blockchain_token_id", "42").Error
	if err == nil {
		t.Fatal("expected the database to reject two trees claiming the same on-chain token id")
	}
	if !isUniqueViolation(err) {
		t.Errorf("expected a unique violation, got %v", err)
	}
}

func contains(haystack, needle string) bool {
	for i := 0; i+len(needle) <= len(haystack); i++ {
		if haystack[i:i+len(needle)] == needle {
			return true
		}
	}
	return false
}

var _ = fmt.Sprintf
