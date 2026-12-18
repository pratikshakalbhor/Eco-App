package main

import (
	"ecochain-backend/config"
	"ecochain-backend/routes"
	"fmt"
	"log"
	"os"
	"strings"
	"time"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	"github.com/joho/godotenv"
)

func validateJWTConfig() error {
	if len(os.Getenv("JWT_SECRET")) < 32 {
		return fmt.Errorf("JWT_SECRET must be at least 32 characters (generate with: openssl rand -hex 32)")
	}
	return nil
}

func main() {
	// Load environment variables
	if err := godotenv.Load(); err != nil {
		log.Println("Error loading .env file, using system env")
	}

	// Refuse to start with a weak signing secret. JWT_SECRET protects every
	// session cookie; a short secret is trivially brute-forced.
	if err := validateJWTConfig(); err != nil {
		log.Fatal(err)
	}

	// Initialize Database
	config.InitDB()

	// Initialize Gin Router
	r := gin.Default()

	// Configure CORS
	//
	// Origins are read from CORS_ORIGINS (comma-separated) so each
	// environment can specify its own allowlist. Local development hosts are
	// included by default. NEVER use "*" here because authenticated requests
	// carry credentials (Authorization header / cookies).
	allowedOrigins := []string{"http://localhost:5173", "http://localhost:3000"}
	if extra := os.Getenv("CORS_ORIGINS"); extra != "" {
		for _, o := range strings.Split(extra, ",") {
			o = strings.TrimSpace(o)
			if o != "" && o != "*" {
				allowedOrigins = append(allowedOrigins, o)
			}
		}
	}

	r.Use(cors.New(cors.Config{
		AllowOrigins:     allowedOrigins,
		AllowMethods:     []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowHeaders:     []string{"Origin", "Content-Type", "Accept", "Authorization"},
		ExposeHeaders:    []string{"Content-Length"},
		AllowCredentials: true,
		MaxAge:           12 * time.Hour,
	}))

	// Setup Routes
	routes.SetupRoutes(r)

	// Start Server
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	log.Printf("EcoChain Backend running on http://0.0.0.0:%s", port)
	r.Run("0.0.0.0:" + port)
}
