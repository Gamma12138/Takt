package server

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io/fs"
	"net/http"
	"path"
	"strings"
)

const (
	maxVaultBodyBytes     = 1 << 20 // 1 MiB
	contentSecurityPolicy = "default-src 'self'; " +
		"script-src 'self'; " +
		"script-src-attr 'none'; " +
		"style-src 'self' 'unsafe-inline'; " +
		"img-src 'self' data: blob:; " +
		"font-src 'self'; " +
		"connect-src 'self'; " +
		"media-src 'self' blob:; " +
		"object-src 'none'; " +
		"base-uri 'none'; " +
		"frame-ancestors 'none'; " +
		"form-action 'self'"
)

type putVaultRequest struct {
	ExpectedVersion int64         `json:"expectedVersion"`
	Envelope        VaultEnvelope `json:"envelope"`
}

// NewHandler wires the Takt zero-knowledge sync API and embedded static UI.
func NewHandler(store *FileStore, syncToken string, webFS fs.FS) http.Handler {
	mux := http.NewServeMux()
	expectedDigest := sha256.Sum256([]byte(syncToken))

	requireAuth := func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			raw, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
			actualDigest := sha256.Sum256([]byte(raw))
			if !ok || subtle.ConstantTimeCompare(actualDigest[:], expectedDigest[:]) != 1 {
				writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
				return
			}
			next(w, r)
		}
	}

	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, _ *http.Request) {
		hasVault, version, err := store.Health()
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "storage unavailable"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"status":   "ok",
			"app":      "takt",
			"storage":  "file",
			"hasVault": hasVault,
			"version":  version,
		})
	})

	mux.HandleFunc("GET /api/vault", requireAuth(func(w http.ResponseWriter, _ *http.Request) {
		rec, err := store.Get()
		if errors.Is(err, ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "vault not found"})
			return
		}
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "read failed"})
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, http.StatusOK, rec)
	}))

	mux.HandleFunc("PUT /api/vault", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, maxVaultBodyBytes)
		defer r.Body.Close()

		var req putVaultRequest
		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		if err := dec.Decode(&req); err != nil {
			if _, ok := errors.AsType[*http.MaxBytesError](err); ok {
				writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "payload too large"})
				return
			}
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid json payload"})
			return
		}

		saved, err := store.Put(req.ExpectedVersion, req.Envelope)
		if errors.Is(err, ErrInvalidEnvelope) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		if errors.Is(err, ErrVersionConflict) {
			writeJSON(w, http.StatusConflict, map[string]any{
				"error":  "version conflict",
				"latest": saved,
			})
			return
		}
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "write failed"})
			return
		}

		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, http.StatusOK, map[string]any{
			"version":   saved.Version,
			"updatedAt": saved.UpdatedAt,
		})
	}))

	mux.HandleFunc("DELETE /api/vault", requireAuth(func(w http.ResponseWriter, _ *http.Request) {
		if err := store.Delete(); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "delete failed"})
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
	}))

	mux.HandleFunc("GET /api/vault/snapshots", requireAuth(func(w http.ResponseWriter, _ *http.Request) {
		snaps, err := store.ListSnapshots()
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "snapshot list failed"})
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, http.StatusOK, map[string]any{"snapshots": snaps})
	}))

	if webFS != nil {
		fileServer := http.FileServerFS(webFS)
		mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
			if strings.HasPrefix(r.URL.Path, "/api/") {
				writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
				return
			}
			cleaned := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
			if cleaned == "" || cleaned == "." {
				cleaned = "index.html"
			}
			if _, err := fs.Stat(webFS, cleaned); err != nil {
				r2 := r.Clone(r.Context())
				r2.URL.Path = "/"
				w.Header().Set("Cache-Control", "no-cache")
				fileServer.ServeHTTP(w, r2)
				return
			}
			if strings.HasPrefix(cleaned, "assets/") {
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			} else {
				w.Header().Set("Cache-Control", "no-cache")
			}
			fileServer.ServeHTTP(w, r)
		})
	}

	return securityHeaders(mux)
}

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", contentSecurityPolicy)
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "no-referrer")
		next.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
