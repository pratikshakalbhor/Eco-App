package main

import (
	"ecochain-backend/config"
	"ecochain-backend/models"
	"fmt"
	"log"
	"time"

	"github.com/joho/godotenv"
)

func main() {
	if err := godotenv.Load(".env"); err != nil {
		_ = godotenv.Load("../.env")
	}

	config.InitDB()

	var users []models.User
	if err := config.DB.
		Select("id", "wallet_address", "role", "created_at").
		Order("created_at ASC").
		Find(&users).Error; err != nil {
		log.Fatal("Failed to list users:", err)
	}

	for _, u := range users {
		fmt.Printf("%s\t%s\t%s\t%s\n", u.ID, u.WalletAddress, u.Role, u.CreatedAt.UTC().Format(time.RFC3339))
	}
}
