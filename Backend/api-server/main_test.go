package main

import "testing"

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
