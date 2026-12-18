package testdb

import "testing"

func TestValidatePostgresTestDSN(t *testing.T) {
	t.Setenv("ALLOW_DESTRUCTIVE_TESTS", "")

	// Non-test URL and key-value DSNs must be refused.
	for _, bad := range []string{
		"postgres://user:pass@prod.db.internal:5432/ecochain?sslmode=require",
		"postgresql://user:pass@localhost:5432/production",
		"host=localhost port=5432 user=ecochain dbname=ecochain sslmode=disable",
	} {
		if err := ValidatePostgresTestDSN(bad); err == nil {
			t.Errorf("expected error for non-test DSN %q, got nil", bad)
		}
	}

	// Database name or host containing "test" (case-insensitive) is allowed.
	for _, good := range []string{
		"postgres://ecochain:pass@localhost:5432/ecochain_test?sslmode=disable",
		"postgres://ecochain:pass@test-postgres:5432/ecochain?sslmode=disable",
		"host=localhost dbname=EcoChain_Test user=ecochain",
		"host=ci-TEST-db dbname=app user=ecochain",
	} {
		if err := ValidatePostgresTestDSN(good); err != nil {
			t.Errorf("expected DSN %q to be allowed, got: %v", good, err)
		}
	}

	// ALLOW_DESTRUCTIVE_TESTS=true overrides the guard.
	t.Setenv("ALLOW_DESTRUCTIVE_TESTS", "true")
	if err := ValidatePostgresTestDSN("postgres://user:pass@localhost:5432/ecochain"); err != nil {
		t.Errorf("expected ALLOW_DESTRUCTIVE_TESTS=true to allow DSN, got: %v", err)
	}
}

func TestSQLiteEnforcesForeignKeys(t *testing.T) {
	t.Setenv("TEST_DB_DSN", "")
	db := Open(t, "testdb")

	var fk int
	if err := db.Raw("PRAGMA foreign_keys").Scan(&fk).Error; err != nil {
		t.Fatalf("failed to read PRAGMA foreign_keys: %v", err)
	}
	if fk != 1 {
		t.Fatalf("expected PRAGMA foreign_keys=1 in SQLite test harness, got %d", fk)
	}
}
