package controllers

import (
	"ecochain-backend/config"
	"ecochain-backend/models"
	"fmt"
	"log"
	"net/http"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

const (
	creditBalanceEarnedWhere = "user_id = (SELECT CAST(id AS TEXT) FROM users WHERE wallet_address = ?) AND amount > 0 AND tradeable = ?"
	creditBalanceFrozenWhere = "user_id = (SELECT CAST(id AS TEXT) FROM users WHERE wallet_address = ?) AND tradeable = ?"
)

// GetCreditBalance — GET /api/credits/balance
func GetCreditBalance(c *gin.Context) {
	walletAddressRaw, exists := c.Get("walletAddress")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Wallet not connected"})
		return
	}
	walletAddress := fmt.Sprintf("%v", walletAddressRaw)

	var balance struct {
		Earned    float64 `json:"total_earned"`
		Sold      float64 `json:"total_sold"`
		Bought    float64 `json:"total_bought"`
		Listed    float64 `json:"currently_listed"`
		Frozen    float64 `json:"frozen"`
		Available float64 `json:"available"`
	}

	// 1. Calculate Earned (from verified trees)
	config.DB.Model(&models.CarbonCredit{}).
		Where(creditBalanceEarnedWhere, walletAddress, true).
		Select("COALESCE(SUM(amount), 0)").Scan(&balance.Earned)

	// 2. Calculate Sold
	config.DB.Model(&models.MarketplaceTransaction{}).
		Where("seller_wallet = ? AND status = ?", walletAddress, "CONFIRMED").
		Select("COALESCE(SUM(credits_amount), 0)").Scan(&balance.Sold)

	// 3. Calculate Bought
	config.DB.Model(&models.MarketplaceTransaction{}).
		Where("buyer_wallet = ? AND status = ?", walletAddress, "CONFIRMED").
		Select("COALESCE(SUM(credits_amount), 0)").Scan(&balance.Bought)

	// 4. Calculate Currently Listed
	config.DB.Model(&models.MarketplaceListing{}).
		Where("seller_wallet = ? AND status IN ?", walletAddress, []string{"ACTIVE", "PARTIAL"}).
		Select("COALESCE(SUM(credits_total - credits_sold), 0)").Scan(&balance.Listed)

	// 5. Calculate Frozen (credits for trees that were cut and debt not yet cleared)
	config.DB.Model(&models.CarbonCredit{}).
		Where(creditBalanceFrozenWhere, walletAddress, false).
		Select("COALESCE(SUM(amount), 0)").Scan(&balance.Frozen)

	// Final Available Balance
	balance.Available = balance.Earned + balance.Bought - balance.Sold - balance.Listed

	c.JSON(http.StatusOK, balance)
}

// GetCreditHistory — GET /api/credits/history
func GetCreditHistory(c *gin.Context) {
	walletAddressRaw, exists := c.Get("walletAddress")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Wallet not connected"})
		return
	}
	walletAddress := fmt.Sprintf("%v", walletAddressRaw)

	history := make([]models.CreditLedger, 0)
	if err := config.DB.Where("wallet = ?", walletAddress).Order("created_at desc").Find(&history).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch credit history"})
		return
	}

	c.JSON(http.StatusOK, history)
}

// RecordCreditEvent appends an entry to the credit ledger.
func RecordCreditEvent(wallet, treeID, eventType string, amount, balanceAfter float64, refID string) {
	RecordCreditEventTx(config.DB, wallet, treeID, eventType, amount, balanceAfter, refID)
}

// RecordCreditEventTx appends an entry to the credit ledger using the
// supplied transaction.
//
// Handlers that record a ledger event while holding a write transaction MUST
// use this instead of RecordCreditEvent: writing through the global
// connection escapes the transaction, so the ledger entry would survive a
// rollback of the balance change it describes.
func RecordCreditEventTx(tx *gorm.DB, wallet, treeID, eventType string, amount, balanceAfter float64, refID string) {
	if err := tryRecordCreditEventTx(tx, wallet, treeID, eventType, amount, balanceAfter, refID); err != nil {
		log.Printf("Error recording credit event: %v", err)
	}
}

func tryRecordCreditEventTx(tx *gorm.DB, wallet, treeID, eventType string, amount, balanceAfter float64, refID string) error {
	event := models.CreditLedger{
		Wallet:       wallet,
		TreeID:       treeID,
		EventType:    eventType,
		Amount:       amount,
		BalanceAfter: balanceAfter,
		ReferenceID:  refID,
	}
	return tx.Create(&event).Error
}
