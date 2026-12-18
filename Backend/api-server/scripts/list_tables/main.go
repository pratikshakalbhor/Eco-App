package main

import (
	"ecochain-backend/config"
	"fmt"
	"log"

	"github.com/joho/godotenv"
)

func main() {
	// Load environment variables if present
	if err := godotenv.Load(".env"); err != nil {
		_ = godotenv.Load("../.env")
	}

	// Initialize Database
	config.InitDB()

	// List all user-defined tables for the active database dialect
	var tables []string
	if config.DB.Dialector != nil && config.DB.Dialector.Name() == "sqlite" {
		if err := config.DB.Raw("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").Scan(&tables).Error; err != nil {
			log.Fatal("Failed to list SQLite tables:", err)
		}
	} else {
		if err := config.DB.Raw("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name").Scan(&tables).Error; err != nil {
			log.Fatal("Failed to list Postgres tables:", err)
		}
	}

	fmt.Println("\n=== EcoChain Database Tables ===")
	if len(tables) == 0 {
		fmt.Println("No tables found.")
	} else {
		for _, table := range tables {
			fmt.Printf(" [✓] %s\n", table)
		}
	}
	fmt.Println("================================")
}
