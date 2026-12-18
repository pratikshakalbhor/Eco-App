package testdb

import (
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"ecochain-backend/config"

	"github.com/glebarez/sqlite"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

type pgPackageState struct {
	db     *gorm.DB
	schema string
}

var (
	pgMu    sync.Mutex
	pgState = map[string]*pgPackageState{}
)

// Open initializes an isolated test database and assigns it to config.DB.
//
// When TEST_DB_DSN is set, tests run against PostgreSQL using one dedicated
// schema per test package process and TRUNCATE all tables between tests.
// To prevent accidentally wiping a non-test database, Open refuses to connect
// to Postgres unless the database name or host contains "test" (case-insensitive)
// or ALLOW_DESTRUCTIVE_TESTS=true is set.
// Otherwise, tests use an isolated file-backed SQLite database in t.TempDir().
func Open(t *testing.T, pkgScope string) *gorm.DB {
	t.Helper()

	dsn := strings.TrimSpace(os.Getenv("TEST_DB_DSN"))
	if dsn == "" {
		return openSQLite(t)
	}
	if err := ValidatePostgresTestDSN(dsn); err != nil {
		t.Fatal(err)
	}
	return openPostgres(t, dsn, pkgScope)
}

// ValidatePostgresTestDSN refuses a Postgres TEST_DB_DSN unless either the
// database name or host contains "test" (case-insensitive) or
// ALLOW_DESTRUCTIVE_TESTS=true is set.
func ValidatePostgresTestDSN(dsn string) error {
	if strings.EqualFold(strings.TrimSpace(os.Getenv("ALLOW_DESTRUCTIVE_TESTS")), "true") {
		return nil
	}
	host, dbName := parseDSNHostAndDB(dsn)
	if strings.Contains(strings.ToLower(dbName), "test") || strings.Contains(strings.ToLower(host), "test") {
		return nil
	}
	return fmt.Errorf(
		"refusing to run destructive test harness against Postgres host=%q dbname=%q: "+
			"database name or host must contain \"test\" (or set ALLOW_DESTRUCTIVE_TESTS=true)",
		host, dbName,
	)
}

func parseDSNHostAndDB(dsn string) (host string, dbName string) {
	lower := strings.ToLower(dsn)
	if strings.HasPrefix(lower, "postgres://") || strings.HasPrefix(lower, "postgresql://") {
		if u, err := url.Parse(dsn); err == nil {
			host = u.Hostname()
			dbName = strings.TrimPrefix(u.Path, "/")
			return host, dbName
		}
	}
	for _, field := range strings.Fields(dsn) {
		k, v, ok := strings.Cut(field, "=")
		if !ok {
			continue
		}
		v = strings.Trim(v, `"'`)
		switch strings.ToLower(k) {
		case "host":
			host = v
		case "dbname":
			dbName = v
		}
	}
	return host, dbName
}

func openSQLite(t *testing.T) *gorm.DB {
	t.Helper()
	// A file-backed SQLite database in t.TempDir() ensures every connection in
	// the pool shares the same schema while WAL + busy_timeout prevent locks
	// from stalling sequential writes.
	dsn := fmt.Sprintf("file:%s?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)&_pragma=foreign_keys(1)",
		filepath.ToSlash(filepath.Join(t.TempDir(), "ecochain-test.db")))
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{
		Logger:         logger.Default.LogMode(logger.Warn),
		TranslateError: true,
	})
	if err != nil {
		t.Fatalf("failed to open sqlite test db: %v", err)
	}
	config.RegisterCallbacks(db)
	config.MigrateAndIndex(db)

	if sqlDB, err := db.DB(); err == nil {
		t.Cleanup(func() { sqlDB.Close() })
	}
	config.DB = db
	return db
}

func openPostgres(t *testing.T, dsn, pkgScope string) *gorm.DB {
	t.Helper()

	state := ensurePostgresPackageDB(t, dsn, pkgScope)
	truncateAllTables(t, state.db, state.schema)
	config.DB = state.db
	return state.db
}

func ensurePostgresPackageDB(t *testing.T, dsn, pkgScope string) *pgPackageState {
	t.Helper()

	pgMu.Lock()
	defer pgMu.Unlock()

	if st, ok := pgState[pkgScope]; ok {
		return st
	}

	schema := sanitizeSchemaName(fmt.Sprintf("test_%s_%d", pkgScope, os.Getpid()))

	adminDB, err := gorm.Open(postgres.New(postgres.Config{
		DSN:                  dsn,
		PreferSimpleProtocol: true,
	}), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Warn),
	})
	if err != nil {
		t.Fatalf("failed to connect to TEST_DB_DSN postgres: %v", err)
	}
	if err := adminDB.Exec(fmt.Sprintf(`DROP SCHEMA IF EXISTS "%s" CASCADE`, schema)).Error; err != nil {
		t.Fatalf("failed to drop stale test schema %q: %v", schema, err)
	}
	if err := adminDB.Exec(fmt.Sprintf(`CREATE SCHEMA "%s"`, schema)).Error; err != nil {
		t.Fatalf("failed to create test schema %q: %v", schema, err)
	}
	if sqlAdmin, err := adminDB.DB(); err == nil {
		sqlAdmin.Close()
	}

	scopedDSN := appendSearchPath(dsn, schema)
	db, err := gorm.Open(postgres.New(postgres.Config{
		DSN:                  scopedDSN,
		PreferSimpleProtocol: true,
	}), &gorm.Config{
		Logger:         logger.Default.LogMode(logger.Warn),
		TranslateError: true,
	})
	if err != nil {
		t.Fatalf("failed to connect to scoped postgres schema %q: %v", schema, err)
	}
	if sqlDB, err := db.DB(); err == nil {
		sqlDB.SetMaxOpenConns(16)
		sqlDB.SetMaxIdleConns(8)
	}

	config.RegisterCallbacks(db)
	config.MigrateAndIndex(db)

	st := &pgPackageState{db: db, schema: schema}
	pgState[pkgScope] = st
	return st
}

func truncateAllTables(t *testing.T, db *gorm.DB, schema string) {
	t.Helper()

	var tables []string
	if err := db.Raw(
		`SELECT tablename FROM pg_tables WHERE schemaname = ? ORDER BY tablename`, schema,
	).Scan(&tables).Error; err != nil {
		t.Fatalf("failed to list tables in schema %q: %v", schema, err)
	}
	if len(tables) == 0 {
		return
	}

	quoted := make([]string, len(tables))
	for i, tbl := range tables {
		quoted[i] = fmt.Sprintf(`"%s"."%s"`, schema, tbl)
	}
	stmt := "TRUNCATE TABLE " + strings.Join(quoted, ", ") + " RESTART IDENTITY CASCADE"
	if err := db.Exec(stmt).Error; err != nil {
		t.Fatalf("failed to truncate tables in schema %q: %v", schema, err)
	}
}

// CleanupPackages drops any Postgres test schemas created by this test binary.
func CleanupPackages() {
	pgMu.Lock()
	defer pgMu.Unlock()

	dsn := strings.TrimSpace(os.Getenv("TEST_DB_DSN"))
	for pkg, st := range pgState {
		if sqlDB, err := st.db.DB(); err == nil {
			sqlDB.Close()
		}
		if dsn != "" {
			if adminDB, err := gorm.Open(postgres.New(postgres.Config{
				DSN:                  dsn,
				PreferSimpleProtocol: true,
			}), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)}); err == nil {
				_ = adminDB.Exec(fmt.Sprintf(`DROP SCHEMA IF EXISTS "%s" CASCADE`, st.schema)).Error
				if sqlAdmin, err := adminDB.DB(); err == nil {
					sqlAdmin.Close()
				}
			}
		}
		delete(pgState, pkg)
	}
}

func appendSearchPath(dsn, schema string) string {
	lower := strings.ToLower(dsn)
	if strings.HasPrefix(lower, "postgres://") || strings.HasPrefix(lower, "postgresql://") {
		u, err := url.Parse(dsn)
		if err == nil {
			q := u.Query()
			q.Set("search_path", schema)
			u.RawQuery = q.Encode()
			return u.String()
		}
	}
	return dsn + " search_path=" + schema
}

func sanitizeSchemaName(raw string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(raw) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '_' {
			b.WriteRune(r)
		} else {
			b.WriteByte('_')
		}
	}
	return b.String()
}
