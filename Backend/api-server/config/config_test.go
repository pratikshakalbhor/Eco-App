package config

import (
	"os"
	"testing"

	"ecochain-backend/models"
	"github.com/google/uuid"
)

// setupFallbackDB runs InitDB with the SQLite fallback enabled inside a
// temporary working directory so no ecochain.db file is left in the repo.
func setupFallbackDB(t *testing.T) {
	t.Helper()
	origWD, err := os.Getwd()
	if err != nil {
		t.Fatal("failed to get wd:", err)
	}
	tmpDir := t.TempDir()
	if err := os.Chdir(tmpDir); err != nil {
		t.Fatal("failed to chdir to temp dir:", err)
	}
	t.Setenv("DB_HOST", "127.0.0.1")
	t.Setenv("DB_PORT", "1")
	t.Setenv("DB_SSLMODE", "disable")
	t.Setenv("ALLOW_SQLITE_FALLBACK", "true")
	InitDB()
	if DB == nil {
		t.Fatal("expected InitDB to leave a usable database handle")
	}
	sqlDB, err := DB.DB()
	if err != nil {
		t.Fatal("failed to get sql db:", err)
	}
	t.Cleanup(func() {
		sqlDB.Close()
		DB = nil
		_ = os.Chdir(origWD)
	})
}

func TestOpenDatabase_RefusesSQLiteFallbackUnlessExplicitlyAllowed(t *testing.T) {
	t.Setenv("DB_HOST", "127.0.0.1")
	t.Setenv("DB_PORT", "1")
	t.Setenv("DB_SSLMODE", "disable")
	t.Setenv("ALLOW_SQLITE_FALLBACK", "")

	db, fallback, err := openDatabase()
	if err == nil {
		if db != nil {
			if sqlDB, sErr := db.DB(); sErr == nil {
				sqlDB.Close()
			}
		}
		t.Fatal("expected error when Postgres is unavailable and ALLOW_SQLITE_FALLBACK is unset")
	}
	if fallback {
		t.Fatal("expected fallback=false when refused")
	}
}

func TestInitDB_FallsBackToSQLiteWhenPostgresIsUnavailable(t *testing.T) {
	setupFallbackDB(t)

	if err := DB.AutoMigrate(&models.User{}); err != nil {
		t.Fatal("fallback database should be usable:", err)
	}

	user := models.User{WalletAddress: "0xfallback-" + uuid.New().String(), Role: "user"}
	if err := DB.Create(&user).Error; err != nil {
		t.Fatal("expected to write to the SQLite fallback:", err)
	}
	if user.ID == (models.User{}).ID {
		t.Fatal("expected an ID to be assigned")
	}
}

func TestInitDB_SupportsTranslateErrorConfig(t *testing.T) {
	db := setupIndexTestDB(t)
	if err := db.AutoMigrate(&models.User{}); err != nil {
		t.Fatal("expected automigrate to succeed:", err)
	}
}
