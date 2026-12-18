package controllers

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/textproto"
	"os"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(req *http.Request) (*http.Response, error) {
	return f(req)
}

func mockPinataTransport(t *testing.T, fn roundTripFunc) {
	t.Helper()
	orig := ipfsHTTPClient
	ipfsHTTPClient = &http.Client{
		Timeout:   uploadTimeout,
		Transport: fn,
	}
	t.Cleanup(func() {
		ipfsHTTPClient = orig
	})
}

func ipfsRouter() *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("userID", "u1")
		c.Next()
	})
	r.POST("/api/media/upload", UploadToIPFS)
	return r
}

// multipartFileBody builds a multipart body with one file field, setting the
// part's Content-Type header the way a browser would.
func multipartFileBody(fieldName, fileName, contentType string, content []byte) (string, *bytes.Buffer) {
	body := &bytes.Buffer{}
	writer := multipart.NewWriter(body)
	partHeader := textproto.MIMEHeader{
		"Content-Disposition": []string{fmt.Sprintf(`form-data; name="%s"; filename="%s"`, fieldName, fileName)},
	}
	if contentType != "" {
		partHeader["Content-Type"] = []string{contentType}
	}
	partWriter, err := writer.CreatePart(partHeader)
	if err != nil {
		panic(err)
	}
	if _, err := io.Copy(partWriter, bytes.NewReader(content)); err != nil {
		panic(err)
	}
	if err := writer.Close(); err != nil {
		panic(err)
	}
	return writer.FormDataContentType(), body
}

func resetQuotaAndEnv(t *testing.T) {
	t.Helper()
	os.Unsetenv("IPFS_QUOTA_PER_HOUR")
	quotaMu.Lock()
	userQuota = map[string]quotaEntry{}
	quotaMu.Unlock()
	t.Cleanup(func() {
		os.Unsetenv("IPFS_QUOTA_PER_HOUR")
		quotaMu.Lock()
		userQuota = map[string]quotaEntry{}
		quotaMu.Unlock()
		PinataEndpoint = "https://api.pinata.cloud/pinning/pinFileToIPFS"
	})
}

func TestUploadToIPFS_RejectsOversizeFile(t *testing.T) {
	resetQuotaAndEnv(t)
	r := ipfsRouter()

	// 6 MB exceeds the 5 MB limit.
	content := make([]byte, 6*1024*1024)
	for i := range content {
		content[i] = 'A'
	}
	ct, body := multipartFileBody("file", "big.bin", "application/octet-stream", content)

	w := httptest.NewRecorder()
	req, _ := http.NewRequest(http.MethodPost, "/api/media/upload", body)
	req.Header.Set("Content-Type", ct)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 413 for an oversize upload, got %d: %s", w.Code, w.Body.String())
	}
}

func TestUploadToIPFS_RejectsNonImage(t *testing.T) {
	resetQuotaAndEnv(t)
	r := ipfsRouter()

	ct, body := multipartFileBody("file", "notes.txt", "text/plain", []byte("hello world"))

	w := httptest.NewRecorder()
	req, _ := http.NewRequest(http.MethodPost, "/api/media/upload", body)
	req.Header.Set("Content-Type", ct)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("expected 415 for a non-image upload, got %d: %s", w.Code, w.Body.String())
	}
}

func TestUploadToIPFS_AcceptsImageAndForwardsToPinata(t *testing.T) {
	resetQuotaAndEnv(t)

	mockPinataTransport(t, func(req *http.Request) (*http.Response, error) {
		if req.Method != http.MethodPost {
			return &http.Response{
				StatusCode: http.StatusMethodNotAllowed,
				Body:       io.NopCloser(bytes.NewBufferString("method not allowed")),
				Header:     make(http.Header),
			}, nil
		}
		return &http.Response{
			StatusCode: http.StatusOK,
			Body:       io.NopCloser(bytes.NewBufferString(`{"IpfsHash":"QmTestHash123","PinSize":42}`)),
			Header:     http.Header{"Content-Type": []string{"application/json"}},
		}, nil
	})

	r := ipfsRouter()
	// PNG magic bytes followed by an empty IHDR chunk is enough for sniffing.
	png := append([]byte{0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a}, make([]byte, 100)...)
	ct, body := multipartFileBody("file", "tree.png", "image/png", png)

	w := httptest.NewRecorder()
	req, _ := http.NewRequest(http.MethodPost, "/api/media/upload", body)
	req.Header.Set("Content-Type", ct)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 for a valid image upload, got %d: %s", w.Code, w.Body.String())
	}
	var got struct {
		IpfsHash string `json:"ipfs_hash"`
		URL      string `json:"url"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatal("failed to decode response:", err)
	}
	if got.IpfsHash != "QmTestHash123" {
		t.Errorf("expected the Pinata hash echoed back, got %q", got.IpfsHash)
	}
}

func TestUploadToIPFS_EnforcesHourlyQuota(t *testing.T) {
	resetQuotaAndEnv(t)
	os.Setenv("IPFS_QUOTA_PER_HOUR", "1")

	mockPinataTransport(t, func(req *http.Request) (*http.Response, error) {
		return &http.Response{
			StatusCode: http.StatusOK,
			Body:       io.NopCloser(bytes.NewBufferString(`{"IpfsHash":"QmTestHash123"}`)),
			Header:     http.Header{"Content-Type": []string{"application/json"}},
		}, nil
	})

	// Use a dedicated user id so earlier tests in the package cannot consume
	// this test's quota.
	r := gin.New()
	gin.SetMode(gin.TestMode)
	r.Use(func(c *gin.Context) {
		c.Set("userID", "quota-user")
		c.Next()
	})
	r.POST("/api/media/upload", UploadToIPFS)

	makeUpload := func() (*http.Request, string) {
		png := append([]byte{0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a}, make([]byte, 100)...)
		ct, body := multipartFileBody("file", "tree.png", "image/png", png)
		req, _ := http.NewRequest(http.MethodPost, "/api/media/upload", body)
		req.Header.Set("Content-Type", ct)
		return req, ct
	}

	first := httptest.NewRecorder()
	req, _ := makeUpload()
	r.ServeHTTP(first, req)
	if first.Code != http.StatusOK {
		t.Fatalf("expected 200 for the first upload, got %d: %s", first.Code, first.Body.String())
	}

	second := httptest.NewRecorder()
	req2, _ := makeUpload()
	r.ServeHTTP(second, req2)
	if second.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 for the second upload within the hour, got %d: %s", second.Code, second.Body.String())
	}
}

func TestUploadToIPFS_RejectsSpoofedMIMEMagicBytes(t *testing.T) {
	resetQuotaAndEnv(t)
	r := ipfsRouter()

	// Declares image/png but payload is plain text (fails magic-byte sniffing).
	ct, body := multipartFileBody("file", "evil.png", "image/png", []byte("not really a png"))
	w := httptest.NewRecorder()
	req, _ := http.NewRequest(http.MethodPost, "/api/media/upload", body)
	req.Header.Set("Content-Type", ct)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("expected 415 for spoofed MIME type, got %d: %s", w.Code, w.Body.String())
	}

	// Declares image/svg+xml (not in jpeg/png/webp allowlist).
	ct2, body2 := multipartFileBody("file", "icon.svg", "image/svg+xml", []byte("<svg></svg>"))
	w2 := httptest.NewRecorder()
	req2, _ := http.NewRequest(http.MethodPost, "/api/media/upload", body2)
	req2.Header.Set("Content-Type", ct2)
	r.ServeHTTP(w2, req2)

	if w2.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("expected 415 for disallowed image/svg+xml, got %d: %s", w2.Code, w2.Body.String())
	}
}

func TestUploadToIPFS_ClientHas30SecondTimeout(t *testing.T) {
	if ipfsHTTPClient.Timeout != 30*time.Second {
		t.Fatalf("expected 30s upload HTTP client timeout, got %v", ipfsHTTPClient.Timeout)
	}
}
