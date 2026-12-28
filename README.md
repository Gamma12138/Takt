# Takt (`TK-01`)

Pure-frontend, Swiss hardware-inspired RFC 6238 TOTP authenticator built with
**Vite + Vanilla TypeScript + Modern CSS + Native Web Crypto API**. Zero
backend, zero framework overhead.

## Highlights

- **RFC 6238 / 4226 TOTP Engine**: Native `crypto.subtle` HMAC (`SHA-1`,
  `SHA-256`, `SHA-512`), 6-digit or 8-digit codes, custom refresh periods,
  real-time 30-segment mechanical dial, and next-code preview.
- **Local AES-256-GCM Vault**: Optional master password protection using
  PBKDF2-SHA256 (600,000 iterations) + AES-256-GCM with fresh 12-byte IVs per
  write, idle auto-lock, encrypted `.takt.json` backup/restore, and
  `otpauth://` URI export.
- **QR & Migration Support**: Upload/drop QR images or scan via webcam locally
  (`jsQR`), import single/multi-line `otpauth://totp/...` and Google
  Authenticator `otpauth-migration://` payloads, and export scannable SVG QR
  codes.
- **Flat Swiss Aesthetics & i18n**: Ceramic Matte (Light) and Anodized Matte
  (Dark) themes on a shared `1px` hairline grid, built-in `zh / en` live
  switching, click-to-copy cells, drag-and-drop sorting, tag filtering, and
  keyboard shortcuts (`/` search, `N` add, `1-9` copy, `L` lock, `Esc` close).

## Commands

```bash
pnpm install
pnpm dev         # Start Vite dev server (pure-frontend mode)
pnpm typecheck   # Strict TypeScript check
pnpm test        # Run Vitest unit tests (RFC 6238 vectors, i18n, AES-GCM)
pnpm build       # Production static bundle in dist/
pnpm build:embed # Build frontend and copy into server/web/ for Go embed
pnpm check       # Run typecheck + test + build

# Go zero-knowledge sync server (Go 1.26+ stdlib, zero external deps)
go test -race ./...
CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -trimpath -ldflags='-s -w' \
  -o takt-server ./cmd/takt-server
```

## Self-Hosting (Raspberry Pi / Docker)

- Single static binary embeds `dist/` and exposes `/api/health`, `/api/vault`,
  and `/api/vault/snapshots`.
- Required env var: `TAKT_SYNC_TOKEN` (minimum 12 chars; server refuses to start
  without it). Optional: `TAKT_ADDR` (`:8092`), `TAKT_DATA_DIR` (`./data`),
  `TAKT_MAX_BACKUPS` (`5`).
- Storage: crash-safe atomic `/data/vault.json` (AES-256-GCM ciphertext only;
  server rejects plaintext) with rolling snapshots `vault.json.1..5`.
- HTTPS for Web Crypto API: expose `:8092` via Tailscale Serve
  (`sudo tailscale serve --bg --https=8443 http://127.0.0.1:8092`) or a
  Cloudflare Tunnel.
