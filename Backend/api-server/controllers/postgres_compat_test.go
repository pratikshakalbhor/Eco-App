package controllers

import (
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"ecochain-backend/config"
	"ecochain-backend/models"

	"github.com/google/uuid"
	"gorm.io/driver/postgres"
	"gorm.io/gorm/schema"
)

// TestPostgresColumnTypesAndQueryCasts fails even on SQLite whenever a raw SQL
// comparison joins a Postgres `text` column against a Postgres `uuid` column
// without casting to TEXT, catching SQLSTATE 42883 regressions locally.
func TestPostgresColumnTypesAndQueryCasts(t *testing.T) {
	pgDialector := postgres.New(postgres.Config{})
	cache := &sync.Map{}
	namer := schema.NamingStrategy{}

	colType := func(model interface{}, dbCol string) string {
		t.Helper()
		s, err := schema.Parse(model, cache, namer)
		if err != nil {
			t.Fatalf("failed to parse schema %T: %v", model, err)
		}
		field := s.LookUpField(dbCol)
		if field == nil {
			t.Fatalf("missing field %q on %T", dbCol, model)
		}
		return pgDialector.DataTypeOf(field)
	}

	// Verify exact Postgres DDL column types from models.go.
	if got := colType(&models.User{}, "id"); got != "uuid" {
		t.Fatalf("expected users.id to be uuid, got %q", got)
	}
	if got := colType(&models.Tree{}, "id"); got != "uuid" {
		t.Fatalf("expected trees.id to be uuid, got %q", got)
	}
	if got := colType(&models.Tree{}, "tree_id"); got != "text" {
		t.Fatalf("expected trees.tree_id to be text, got %q", got)
	}
	if got := colType(&models.CarbonCredit{}, "tree_id"); got != "text" {
		t.Fatalf("expected carbon_credits.tree_id to be text, got %q", got)
	}
	if got := colType(&models.CarbonCredit{}, "user_id"); got != "text" {
		t.Fatalf("expected carbon_credits.user_id to be text, got %q", got)
	}
	if got := colType(&models.EnvironmentalLoss{}, "tree_id"); got != "text" {
		t.Fatalf("expected environmental_losses.tree_id to be text, got %q", got)
	}

	// Assert that every query comparing a text foreign-reference column against
	// users.id or trees.id (uuid) explicitly casts the uuid column to TEXT.
	if !strings.Contains(speciesStatsQuery, "cc.tree_id = CAST(t.id AS TEXT)") {
		t.Errorf("GetSpeciesStats query must cast t.id to TEXT when matching cc.tree_id: %s", speciesStatsQuery)
	}
	if !strings.Contains(speciesStatsQuery, "el.tree_id = t.tree_id") {
		t.Errorf("GetSpeciesStats query must match el.tree_id to t.tree_id (both text): %s", speciesStatsQuery)
	}
	if !strings.Contains(creditBalanceEarnedWhere, "SELECT CAST(id AS TEXT) FROM users") {
		t.Errorf("GetCreditBalance earned query must cast users.id to TEXT: %s", creditBalanceEarnedWhere)
	}
	if !strings.Contains(creditBalanceFrozenWhere, "SELECT CAST(id AS TEXT) FROM users") {
		t.Errorf("GetCreditBalance frozen query must cast users.id to TEXT: %s", creditBalanceFrozenWhere)
	}
	if !strings.Contains(unfreezeOriginalTreeCreditsWhere, "SELECT CAST(id AS TEXT) FROM trees") {
		t.Errorf("VerifyTree unfreeze query must cast trees.id to TEXT: %s", unfreezeOriginalTreeCreditsWhere)
	}
}

// TestVerifyTree_AutoClearRollbackOnErrorDoesNotLeavePartialState ensures that
// when a DB failure occurs inside VerifyTree's replacement-debt auto-clear, the
// whole transaction rolls back cleanly instead of committing partial state or
// hitting SQLSTATE 25P02 on subsequent statements.
func TestVerifyTree_AutoClearRollbackOnErrorDoesNotLeavePartialState(t *testing.T) {
	setupTestEnv(t)
	t.Setenv("RPC_URL", "")
	db := setupTestDB(t)

	debt, original, replacement := createReplantScenario(t, db, "PENDING_VERIFICATION", 1)
	db.Model(&models.Tree{}).Where("id = ?", replacement.ID).
		Updates(map[string]interface{}{"is_replacement": true, "replanted_debt_id": debt.ID})
	db.Create(&models.ReplacementTree{ID: uuid.New(), DebtID: debt.ID, TreeID: replacement.TreeID, LinkedAt: time.Now()})
	db.Create(&models.CarbonCredit{
		ID: uuid.New(), UserID: original.PlanterID, TreeID: original.ID,
		Amount: 2, Type: "verification_reward", Tradeable: false,
		TransactionHash: "0xfrozen-rollback",
	})

	// Drop restoration_certificates before calling VerifyTree so the auto-clear
	// step fails mid-transaction inside clearOrUpdateReplacementDebtTx.
	if err := db.Exec("DROP TABLE restoration_certificates").Error; err != nil {
		t.Fatalf("failed to drop restoration_certificates: %v", err)
	}
	t.Cleanup(func() {
		config.MigrateAndIndex(db)
		if !db.Migrator().HasTable(&models.RestorationCertificate{}) {
			t.Fatalf("expected restoration_certificates to be restored after cleanup MigrateAndIndex")
		}
	})

	r := setupIntegrityRouter(uuid.New(), "0xverifier")
	r.POST("/api/trees/:id/verify", VerifyTree)

	w := postJSON(t, r, "/api/trees/"+replacement.ID.String()+"/verify", map[string]interface{}{
		"status": "VERIFIED",
	})
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500 when auto-clear fails inside tx, got %d: %s", w.Code, w.Body.String())
	}

	var reloadedTree models.Tree
	db.First(&reloadedTree, "id = ?", replacement.ID)
	if reloadedTree.Status != "PENDING_VERIFICATION" {
		t.Errorf("expected tree verification to roll back, got status %s", reloadedTree.Status)
	}

	var reloadedDebt models.ReplantationDebt
	db.First(&reloadedDebt, "id = ?", debt.ID)
	if reloadedDebt.Status == "CLEARED" {
		t.Errorf("expected debt not to be marked CLEARED after rollback")
	}

	var credit models.CarbonCredit
	db.First(&credit, "tree_id = ?", original.ID)
	if credit.Tradeable {
		t.Errorf("expected original credit freeze to remain intact after rollback")
	}
}
