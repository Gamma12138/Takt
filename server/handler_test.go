package server

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func TestHandlerAuthSyncDeleteAndCSP(t *testing.T) {
	store, err := NewFileStore(t.TempDir(), 5)
	if err != nil {
		t.Fatalf("NewFileStore: %v", err)
	}
	webFS := fstest.MapFS{
		"index.html":        {Data: []byte("<!doctype html><title>Takt</title>")},
		"assets/app-123.js": {Data: []byte("console.log('takt')")},
	}
	token := "super-secret-sync-token-12345"
	h := NewHandler(store, token, webFS)

	// 1. Public health endpoint + strict CSP header
	req := httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/api/health", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("health status=%d body=%s", rec.Code, rec.Body.String())
	}
	csp := rec.Header().Get("Content-Security-Policy")
	if !strings.Contains(csp, "script-src-attr 'none'") || !strings.Contains(csp, "default-src 'self'") {
		t.Fatalf("missing strict CSP header: %q", csp)
	}

	// 2. Unauthorized vault GET -> 401 (both missing and wrong-length token)
	req = httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/api/vault", nil)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", rec.Code)
	}
	req = httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/api/vault", nil)
	req.Header.Set("Authorization", "Bearer short")
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for wrong token, got %d", rec.Code)
	}

	// 3. Authorized GET when empty -> 404
	req = httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/api/vault", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d", rec.Code)
	}

	// 4. Authorized PUT v0 -> v1
	body, _ := json.Marshal(putVaultRequest{
		ExpectedVersion: 0,
		Envelope:        sampleEnvelope("encrypted-v1"),
	})
	req = httptest.NewRequestWithContext(t.Context(), http.MethodPut, "/api/vault", bytes.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+token)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT v1 failed: %d %s", rec.Code, rec.Body.String())
	}

	// 5. Conflicting PUT with expectedVersion 0 -> 409 with latest
	req = httptest.NewRequestWithContext(t.Context(), http.MethodPut, "/api/vault", bytes.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+token)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusConflict {
		t.Fatalf("expected 409, got %d", rec.Code)
	}

	// 6. Oversized PUT -> 413
	huge := `{"expectedVersion":1,"envelope":{"format":"takt-vault","version":2,"rev":2,"kdf":"PBKDF2-SHA256","iterations":600000,"cipher":"AES-256-GCM","salt":"a","iv":"b","ciphertext":"` + strings.Repeat("x", maxVaultBodyBytes+64) + `"}}`
	req = httptest.NewRequestWithContext(t.Context(), http.MethodPut, "/api/vault", strings.NewReader(huge))
	req.Header.Set("Authorization", "Bearer "+token)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 413, got %d", rec.Code)
	}

	// 7. Authorized DELETE /api/vault removes vault & snapshots
	req = httptest.NewRequestWithContext(t.Context(), http.MethodDelete, "/api/vault", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("DELETE failed: %d %s", rec.Code, rec.Body.String())
	}
	req = httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/api/vault", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 after DELETE, got %d", rec.Code)
	}

	// 8. Embedded static assets + cache headers
	req = httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/assets/app-123.js", nil)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Header().Get("Cache-Control"), "immutable") {
		t.Fatalf("static asset response unexpected: %d %q", rec.Code, rec.Header().Get("Cache-Control"))
	}
}
