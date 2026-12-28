# Takt (`TK-01`)

Zero-knowledge, Swiss hardware-inspired RFC 6238 TOTP authenticator built with
**Vite + Vanilla TypeScript + Modern CSS + Native Web Crypto API**, paired with
an optional zero-dependency Go sync server.

## Highlights

- **RFC 6238 / 4226 TOTP Engine**: Native `crypto.subtle` HMAC (`SHA-1`,
  `SHA-256`, `SHA-512`), 6-digit or 8-digit codes, custom refresh periods,
  real-time 30-segment mechanical dial, and `NEXT` code preview.
- **v2 Authenticated AES-256-GCM Vault**: Master password protection using
  PBKDF2-SHA256 (`600,000` iterations, bounded to `100,000–2,000,000`) +
  AES-256-GCM with fresh 12-byte IVs, GCM AAD binding KDF parameters/salt/rev,
  monotonic client revision anti-rollback, idle auto-lock, and encrypted
  `.takt.json` backup/restore.
- **Zero Third-Party Network Calls & Strict CSP**: No external fonts or CDNs;
  enforces `default-src 'self'; script-src 'self'; script-src-attr 'none'`.
- **QR & Migration Support**: Local `jsQR` image/webcam scanning, single/multi-line
  `otpauth://totp/...` and Google Authenticator `otpauth-migration://` import
  (including unencoded `+`), offline issuer normalization & auto-tagging backed
  by [2FA Directory](https://2fa.directory) (MIT, 1,650+ domains), and SVG QR
  export.
- **Mobile-First PWA & Flat Swiss UI**: Ceramic Matte (Light) and Anodized Matte
  (Dark) themes, `zh / en` live switching, sticky search/filter strip,
  bottom-sheet action menus, and safe-area PWA manifest.

## Commands

```bash
pnpm install
pnpm dev         # Start Vite dev server (pure-frontend mode)
pnpm typecheck   # Strict TypeScript check
pnpm test        # Run Vitest unit tests
pnpm build       # Production static bundle in dist/
pnpm build:embed # Build frontend and copy into server/web/ for Go embed
pnpm check       # Run typecheck + test + build

# Go zero-knowledge sync server (Go 1.26+ stdlib, zero external deps)
go test -race ./...
CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -trimpath -ldflags='-s -w' \
  -o takt-server ./cmd/takt-server
```

## Self-Hosting (Raspberry Pi / Docker)

1. Prepare the host data directory owned by UID/GID `1000` (the `scratch` image
   runs as `1000:1000` and fails fast at startup if `/data` is not writable):

   ```bash
   mkdir -p ./data && chown 1000:1000 ./data
   ```

2. Configure `.env` with `TAKT_SYNC_TOKEN` (minimum 12 chars; required).
   Optional: `TAKT_ADDR` (`:8092`), `TAKT_DATA_DIR` (`./data`),
   `TAKT_MAX_BACKUPS` (`5`).

3. Start the container with `docker compose up -d`. The binary embeds `dist/`
   and exposes `GET /api/health`, `GET/PUT/DELETE /api/vault`, and
   `GET /api/vault/snapshots`.

4. **HTTPS for Web Crypto API**: expose `:8092` via Tailscale Serve
   (`sudo tailscale serve --bg --https=8443 http://127.0.0.1:8092`) or a
   Cloudflare Tunnel.
