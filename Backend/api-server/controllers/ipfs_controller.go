package controllers

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

type PinataResponse struct {
	IpfsHash    string `json:"IpfsHash"`
	PinSize     int    `json:"PinSize"`
	Timestamp   string `json:"Timestamp"`
	IsDuplicate bool   `json:"isDuplicate"`
}

const (
	// maxUploadSize caps any single upload at 5 MB.
	maxUploadSize = 5 << 20
	// uploadTimeout bounds how long the backend waits for the IPFS provider.
	uploadTimeout = 30 * time.Second
	// defaultQuotaPerHour is the default per-user upload quota (rolling hour).
	defaultQuotaPerHour = 100
)

// PinataEndpoint is the Pinata upload endpoint. It is a variable (rather than
// a constant) so tests can point it at a local httptest server.
var PinataEndpoint = "https://api.pinata.cloud/pinning/pinFileToIPFS"

// ipfsHTTPClient is the HTTP client used to call Pinata. It is a package
// variable so unit tests can inject an offline transport while preserving the
// 30-second timeout configuration.
var ipfsHTTPClient = &http.Client{Timeout: uploadTimeout}

// allowedImageContentTypes is the MIME allowlist for uploads. The declared
// Content-Type is never trusted on its own; magic bytes are sniffed as well.
var allowedImageContentTypes = map[string]bool{
	"image/jpeg": true,
	"image/png":  true,
	"image/webp": true,
}

// quotaEntry tracks one user's uploads within the current fixed window.
type quotaEntry struct {
	count    int
	windowAt time.Time
}

var (
	quotaMu   sync.Mutex
	userQuota = map[string]quotaEntry{}
)

// quotaPerHour returns the per-user hourly upload limit from
// IPFS_QUOTA_PER_HOUR, falling back to defaultQuotaPerHour.
func quotaPerHour() int {
	if raw := os.Getenv("IPFS_QUOTA_PER_HOUR"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 {
			return n
		}
	}
	return defaultQuotaPerHour
}

// consumeQuota reports whether the user identified by userID may upload
// another file right now. It uses a fixed window that resets every hour.
func consumeQuota(userID string) bool {
	quotaMu.Lock()
	defer quotaMu.Unlock()

	now := time.Now()
	// Prune expired entries periodically so userQuota stays bounded.
	if len(userQuota) > 1000 {
		for k, v := range userQuota {
			if now.Sub(v.windowAt) >= time.Hour {
				delete(userQuota, k)
			}
		}
	}
	entry := userQuota[userID]
	if now.Sub(entry.windowAt) >= time.Hour {
		entry = quotaEntry{windowAt: now}
	}
	if entry.count >= quotaPerHour() {
		return false
	}
	entry.count++
	userQuota[userID] = entry
	return true
}

// sniffImageType reads the first 512 bytes of the file, reports the detected
// content type, and leaves the file positioned at the start.
func sniffImageType(file multipart.File) (string, error) {
	head := make([]byte, 512)
	n, err := io.ReadFull(file, head)
	if err != nil && err != io.EOF && err != io.ErrUnexpectedEOF {
		return "", err
	}
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		return "", err
	}
	return http.DetectContentType(head[:n]), nil
}

func UploadToIPFS(c *gin.Context) {
	// Cap the request body at 5 MB before multipart parsing begins.
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxUploadSize)

	if err := c.Request.ParseMultipartForm(maxUploadSize); err != nil {
		if errors.Is(err, http.ErrMissingBoundary) || err == http.ErrNotMultipart {
			c.JSON(http.StatusBadRequest, gin.H{"error": "No file uploaded"})
			return
		}
		c.JSON(http.StatusRequestEntityTooLarge, gin.H{"error": "File exceeds the 5 MB limit"})
		return
	}

	files := c.Request.MultipartForm.File["file"]
	if len(files) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "No file uploaded"})
		return
	}
	header := files[0]

	// Per-user hourly upload quota.
	userIDRaw, _ := c.Get("userID")
	userID := fmt.Sprintf("%v", userIDRaw)
	if !consumeQuota(userID) {
		c.JSON(http.StatusTooManyRequests, gin.H{"error": "Hourly upload quota exceeded"})
		return
	}

	file, err := header.Open()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to open uploaded file"})
		return
	}
	defer file.Close()

	// The declared MIME type is client-supplied and untrusted, but must still
	// be in the explicit allowlist (jpeg, png, webp).
	declared := header.Header.Get("Content-Type")
	declaredMediaType, _, _ := mime.ParseMediaType(declared)
	declaredMediaType = strings.ToLower(strings.TrimSpace(declaredMediaType))
	if !allowedImageContentTypes[declaredMediaType] {
		c.JSON(http.StatusUnsupportedMediaType, gin.H{"error": "Only JPEG, PNG and WebP image uploads are accepted"})
		return
	}

	// Magic-byte sniffing: reject anything that is not a real JPEG/PNG/WebP.
	detected, err := sniffImageType(file)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to inspect uploaded file"})
		return
	}
	if !allowedImageContentTypes[detected] {
		c.JSON(http.StatusUnsupportedMediaType, gin.H{
			"error":   fmt.Sprintf("Unsupported image type %q (declared %q)", detected, declared),
			"detail":  "Only JPEG, PNG and WebP images are accepted",
		})
		return
	}

	// Re-read the (bounded) file into memory for the multipart upload to Pinata.
	body := &bytes.Buffer{}
	writer := multipart.NewWriter(body)
	part, err := writer.CreateFormFile("file", header.Filename)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to create form file"})
		return
	}
	if _, err := io.Copy(part, file); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to read uploaded file"})
		return
	}
	writer.Close()

	// Call Pinata API with a bounded client timeout.
	req, err := http.NewRequest("POST", PinataEndpoint, body)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to create request to IPFS provider"})
		return
	}

	pinataJWT := os.Getenv("PINATA_JWT")
	if pinataJWT != "" {
		req.Header.Set("Authorization", "Bearer "+pinataJWT)
	} else {
		req.Header.Set("pinata_api_key", os.Getenv("PINATA_API_KEY"))
		req.Header.Set("pinata_secret_api_key", os.Getenv("PINATA_SECRET_KEY"))
	}
	req.Header.Set("Content-Type", writer.FormDataContentType())

	resp, err := ipfsHTTPClient.Do(req)
	if err != nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "IPFS provider unreachable"})
		return
	}
	defer resp.Body.Close()

	respBody, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode != http.StatusOK {
		c.JSON(resp.StatusCode, gin.H{
			"error":   "IPFS provider returned error",
			"details": string(respBody),
		})
		return
	}

	var pinataResp PinataResponse
	if err := json.Unmarshal(respBody, &pinataResp); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to parse IPFS response"})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"ipfs_hash": pinataResp.IpfsHash,
		"url":       fmt.Sprintf("https://gateway.pinata.cloud/ipfs/%s", pinataResp.IpfsHash),
	})
}
