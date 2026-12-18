package config

import (
	"bytes"
	"fmt"
	"log"
	"net/url"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"ecochain-backend/models"

	"github.com/glebarez/sqlite"
	"github.com/google/uuid"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"gorm.io/gorm/schema"
)

var indexTestSchemaSeq atomic.Uint64

func openEmptyIndexTestDB(t *testing.T, logCfg ...logger.Interface) *gorm.DB {
	t.Helper()
	gormCfg := &gorm.Config{TranslateError: true}
	if len(logCfg) > 0 && logCfg[0] != nil {
		gormCfg.Logger = logCfg[0]
	}
	if dsn := strings.TrimSpace(os.Getenv("TEST_DB_DSN")); dsn != "" {
		return openEmptyIndexPostgresDB(t, dsn, gormCfg)
	}

	db, err := gorm.Open(sqlite.Open("file::memory:"), gormCfg)
	if err != nil {
		t.Fatal("failed to open test db:", err)
	}
	sqlDB, err := db.DB()
	if err == nil {
		t.Cleanup(func() { sqlDB.Close() })
	}
	return db
}

func setupIndexTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	db := openEmptyIndexTestDB(t)
	for _, model := range AllModels() {
		if err := db.AutoMigrate(model); err != nil {
			t.Fatalf("failed to automigrate %T: %v", model, err)
		}
	}
	return db
}

func openEmptyIndexPostgresDB(t *testing.T, dsn string, gormCfg *gorm.Config) *gorm.DB {
	t.Helper()
	schemaName := fmt.Sprintf("test_cfg_idx_%d_%d", os.Getpid(), indexTestSchemaSeq.Add(1))
	adminDB, err := gorm.Open(postgres.New(postgres.Config{
		DSN:                  dsn,
		PreferSimpleProtocol: true,
	}), &gorm.Config{})
	if err != nil {
		t.Fatal("failed to connect to TEST_DB_DSN:", err)
	}
	if err := adminDB.Exec(fmt.Sprintf(`CREATE SCHEMA "%s"`, schemaName)).Error; err != nil {
		t.Fatalf("failed to create schema %q: %v", schemaName, err)
	}

	scopedDSN := dsn
	if lower := strings.ToLower(dsn); strings.HasPrefix(lower, "postgres://") || strings.HasPrefix(lower, "postgresql://") {
		if u, parseErr := url.Parse(dsn); parseErr == nil {
			q := u.Query()
			q.Set("search_path", schemaName)
			u.RawQuery = q.Encode()
			scopedDSN = u.String()
		}
	} else {
		scopedDSN = dsn + " search_path=" + schemaName
	}

	db, err := gorm.Open(postgres.New(postgres.Config{
		DSN:                  scopedDSN,
		PreferSimpleProtocol: true,
	}), gormCfg)
	if err != nil {
		t.Fatalf("failed to open scoped postgres schema %q: %v", schemaName, err)
	}
	t.Cleanup(func() {
		if sqlDB, err := db.DB(); err == nil {
			sqlDB.Close()
		}
		_ = adminDB.Exec(fmt.Sprintf(`DROP SCHEMA IF EXISTS "%s" CASCADE`, schemaName)).Error
		if sqlAdmin, err := adminDB.DB(); err == nil {
			sqlAdmin.Close()
		}
	})
	return db
}

func indexExists(t *testing.T, db *gorm.DB, name string) bool {
	t.Helper()
	return indexDefinition(db, name) != ""
}

func TestCreateIntegrityIndexes_CreatesAllIndexes(t *testing.T) {
	db := setupIndexTestDB(t)

	createIntegrityIndexes(db)

	for _, spec := range integrityIndexes {
		if !indexExists(t, db, spec.Name) {
			t.Errorf("expected index %s to be created on %s", spec.Name, spec.Table)
		}
	}
}

func TestReportIntegrityDuplicates_ReportsDuplicatesInsteadOfFailingSilently(t *testing.T) {
	db := setupIndexTestDB(t)

	// Drop the index that AutoMigrate created from the model tag, so that
	// the legacy state — a database that already holds duplicates — can be
	// reproduced.
	db.Exec(`DROP INDEX IF EXISTS uni_carbon_credits_tree_id_type`)

	treeID := uuid.New()
	userID := uuid.New()
	for i := 0; i < 2; i++ {
		if err := db.Create(&models.CarbonCredit{
			ID:        uuid.New(),
			UserID:    userID,
			TreeID:    treeID,
			Amount:    1,
			Type:      "verification_reward",
			Tradeable: true,
		}).Error; err != nil {
			t.Fatalf("failed to seed the duplicate rows: %v", err)
		}
	}

	// The duplicate check must report the offending rows...
	reportIntegrityDuplicates(db)

	// ...and the index creation must fail loudly rather than silently
	// leaving the invariant unenforced.
	createIntegrityIndexes(db)

	if indexExists(t, db, "uni_carbon_credits_tree_id_type") {
		t.Error("expected the unique index NOT to be created while duplicates exist")
	}

	// The other indexes are unaffected by this duplicate and must still be
	// created.
	if !indexExists(t, db, "uni_replacement_trees_tree_id") {
		t.Error("expected the unaffected indexes to still be created")
	}
}

func TestCreateIntegrityIndexes_IgnoresBurnRowsInTheTreeTypeIndex(t *testing.T) {
	db := setupIndexTestDB(t)
	db.Exec(`DROP INDEX IF EXISTS uni_carbon_credits_tree_id_type`)

	// Burn rows are not attributed to a tree (they carry the zero tree id) so
	// several of them may legitimately exist for the same user.
	for i := 0; i < 3; i++ {
		if err := db.Create(&models.CarbonCredit{
			ID:              uuid.New(),
			UserID:          uuid.New(),
			TreeID:          uuid.Nil,
			Amount:          -1,
			Type:            "burned",
			Tradeable:       false,
			TransactionHash: "0xburn" + string(rune('a'+i)),
		}).Error; err != nil {
			t.Fatalf("failed to seed burn rows: %v", err)
		}
	}

	createIntegrityIndexes(db)

	if !indexExists(t, db, "uni_carbon_credits_tree_id_type") {
		t.Error("expected the (tree_id, type) index to be created: burn rows must be excluded from it")
	}
}

func TestMigrateAndIndex_AllTablesAndNoWarnings(t *testing.T) {
	var gormBuf bytes.Buffer
	gormLogger := logger.New(log.New(&gormBuf, "", 0), logger.Config{
		LogLevel:                  logger.Warn,
		IgnoreRecordNotFoundError: true,
	})
	db := openEmptyIndexTestDB(t, gormLogger)

	var stdBuf bytes.Buffer
	prevWriter := log.Writer()
	log.SetOutput(&stdBuf)
	defer log.SetOutput(prevWriter)

	// Run twice so the second pass also exercises existing-table cleanup logic
	// (e.g. skipping Postgres-only DROP CONSTRAINT statements on SQLite).
	MigrateAndIndex(db)
	MigrateAndIndex(db)

	if strings.Contains(stdBuf.String(), "AutoMigrate error") {
		t.Fatalf("unexpected AutoMigrate warning logged:\n%s", stdBuf.String())
	}
	if strings.Contains(gormBuf.String(), "ERROR") || strings.Contains(strings.ToLower(gormBuf.String()), "syntax error") {
		t.Fatalf("unexpected GORM error/warning logged during MigrateAndIndex:\n%s", gormBuf.String())
	}

	for _, model := range AllModels() {
		if !db.Migrator().HasTable(model) {
			t.Errorf("expected table for model %T to exist after MigrateAndIndex", model)
		}
	}
	if !db.Migrator().HasTable("restoration_certificates") {
		t.Error("expected restoration_certificates table to exist after MigrateAndIndex")
	}
}

func TestSchemaRelationships_NoInvertedTreeForeignKeys(t *testing.T) {
	cacheStore := &sync.Map{}
	namer := schema.NamingStrategy{}

	var listingSchema *schema.Schema
	for _, model := range AllModels() {
		s, err := schema.Parse(model, cacheStore, namer)
		if err != nil {
			t.Fatalf("failed to parse GORM schema for %T: %v", model, err)
		}
		if s.Table == "marketplace_listings" {
			listingSchema = s
		}
		for _, rel := range s.Relationships.Relations {
			c := rel.ParseConstraint()
			if c == nil {
				continue
			}
			if c.Schema.Table == "trees" && (c.ReferenceSchema.Table == "marketplace_listings" || c.ReferenceSchema.Table == "cut_reports") {
				t.Errorf("inverted foreign key %s on %s referencing %s", c.Name, c.Schema.Table, c.ReferenceSchema.Table)
			}
			for _, pk := range c.References {
				if pk == nil {
					t.Errorf("constraint %s has nil reference field", c.Name)
					continue
				}
				if !pk.PrimaryKey && !pk.Unique && pk.UniqueIndex == "" {
					t.Errorf("foreign key %s references non-unique column %s.%s", c.Name, c.ReferenceSchema.Table, pk.DBName)
				}
			}
		}
	}

	if listingSchema == nil {
		t.Fatal("marketplace_listings schema not found in AllModels()")
	}
	treeRel, ok := listingSchema.Relationships.Relations["Tree"]
	if !ok {
		t.Fatal("expected Tree relationship on MarketplaceListing")
	}
	if treeRel.Type != schema.BelongsTo {
		t.Errorf("expected MarketplaceListing.Tree to be BelongsTo, got %s", treeRel.Type)
	}
}
