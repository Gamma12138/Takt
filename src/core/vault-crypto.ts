import { decodeBase32, normalizeBase32 } from "./base32";
import type {
  EncryptedVaultEnvelope,
  TotpAlgorithm,
  TotpDigits,
  TotpToken,
  VaultPayload,
} from "./types";

export const DEFAULT_PBKDF2_ITERATIONS = 600_000;
export const MIN_PBKDF2_ITERATIONS = 100_000;
export const MAX_PBKDF2_ITERATIONS = 2_000_000;

const VALID_ALGORITHMS = new Set<TotpAlgorithm>(["SHA-1", "SHA-256", "SHA-512"]);

export function isWebCryptoAvailable(): boolean {
  return Boolean(globalThis.crypto?.subtle);
}

function requireSubtle(): SubtleCrypto {
  if (!globalThis.crypto?.subtle) {
    throw new Error(
      "当前为非 HTTPS 环境，浏览器已禁用 Web Crypto API；请改用 HTTPS（Tailscale / Tunnel）或 localhost 访问",
    );
  }
  return globalThis.crypto.subtle;
}

export function isValidIterations(iterations: unknown): iterations is number {
  return (
    typeof iterations === "number" &&
    Number.isSafeInteger(iterations) &&
    iterations >= MIN_PBKDF2_ITERATIONS &&
    iterations <= MAX_PBKDF2_ITERATIONS
  );
}

export function sanitizeToken(raw: unknown): TotpToken | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (
    typeof r.id !== "string" ||
    !r.id.trim() ||
    typeof r.issuer !== "string" ||
    typeof r.account !== "string" ||
    typeof r.secret !== "string" ||
    typeof r.tag !== "string" ||
    typeof r.pinned !== "boolean" ||
    typeof r.createdAt !== "number" ||
    !Number.isFinite(r.createdAt)
  ) {
    return null;
  }
  if (!VALID_ALGORITHMS.has(r.algorithm as TotpAlgorithm)) return null;
  if (r.digits !== 6 && r.digits !== 8) return null;
  if (
    typeof r.period !== "number" ||
    !Number.isInteger(r.period) ||
    r.period < 5 ||
    r.period > 300
  ) {
    return null;
  }
  let cleanSecret: string;
  try {
    cleanSecret = normalizeBase32(r.secret);
    decodeBase32(cleanSecret);
  } catch {
    return null;
  }

  return {
    id: r.id.trim(),
    issuer: r.issuer.trim() || "Untitled",
    account: r.account.trim() || "account",
    secret: cleanSecret,
    algorithm: r.algorithm as TotpAlgorithm,
    digits: r.digits as TotpDigits,
    period: r.period,
    tag: r.tag.trim() || "General",
    pinned: r.pinned,
    ...(typeof r.accent === "string" && r.accent.trim() ? { accent: r.accent.trim() } : {}),
    createdAt: r.createdAt,
  };
}

export function validateTokenList(raw: unknown): TotpToken[] {
  if (!Array.isArray(raw)) {
    throw new Error("保险库令牌列表格式异常");
  }
  const result: TotpToken[] = [];
  for (const item of raw) {
    const clean = sanitizeToken(item);
    if (!clean) {
      throw new Error("保险库包含无效或畸形的令牌字段");
    }
    result.push(clean);
  }
  return result;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, i + chunk);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function buildEnvelopeAad(
  iterations: number,
  rev: number,
  saltB64: string,
): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(
    `takt-vault|2|PBKDF2-SHA256|${iterations}|AES-256-GCM|${rev}|${saltB64}`,
  );
  return new Uint8Array(encoded);
}

export interface DerivedVaultKey {
  key: CryptoKey;
  salt: Uint8Array;
  iterations: number;
}

/**
 * Derive a non-extractable AES-256-GCM key using PBKDF2-SHA256.
 */
export async function deriveVaultKey(
  password: string,
  salt?: Uint8Array,
  iterations = DEFAULT_PBKDF2_ITERATIONS,
): Promise<DerivedVaultKey> {
  if (!password || password.length < 4) {
    throw new Error("主密码长度至少为 4 个字符");
  }
  if (!isValidIterations(iterations)) {
    throw new Error(
      `PBKDF2 迭代次数超出安全范围 (${MIN_PBKDF2_ITERATIONS}–${MAX_PBKDF2_ITERATIONS})`,
    );
  }
  const subtle = requireSubtle();
  const actualSalt = salt ? new Uint8Array(salt) : crypto.getRandomValues(new Uint8Array(16));
  const rawPassword = new TextEncoder().encode(password);

  const baseKey = await subtle.importKey("raw", rawPassword, "PBKDF2", false, ["deriveKey"]);

  const key = await subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: actualSalt,
      iterations,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );

  return { key, salt: actualSalt, iterations };
}

/**
 * Encrypt vault payload with an already-derived CryptoKey, fresh 12-byte IV,
 * and authenticated AAD binding KDF params, salt, and monotonic revision.
 */
export async function encryptVaultWithKey(
  payload: VaultPayload,
  derived: DerivedVaultKey,
): Promise<EncryptedVaultEnvelope> {
  if (!Number.isSafeInteger(payload.rev) || payload.rev < 1) {
    throw new Error("无效的保险库修订号");
  }
  const cleanTokens = validateTokenList(payload.tokens);
  const cleanPayload: VaultPayload = {
    version: 2,
    rev: payload.rev,
    ...(typeof payload.exportedAt === "number" ? { exportedAt: payload.exportedAt } : {}),
    tokens: cleanTokens,
  };

  const subtle = requireSubtle();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const saltB64 = bytesToBase64(derived.salt);
  const aad = buildEnvelopeAad(derived.iterations, cleanPayload.rev, saltB64);
  const plaintext = new TextEncoder().encode(JSON.stringify(cleanPayload));
  const encrypted = new Uint8Array(
    await subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: aad },
      derived.key,
      plaintext,
    ),
  );

  return {
    format: "takt-vault",
    version: 2,
    rev: cleanPayload.rev,
    kdf: "PBKDF2-SHA256",
    iterations: derived.iterations,
    cipher: "AES-256-GCM",
    salt: saltB64,
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(encrypted),
  };
}

/**
 * Encrypt vault payload from scratch with a password (new random salt + IV).
 */
export async function encryptVault(
  payload: VaultPayload,
  password: string,
  iterations = DEFAULT_PBKDF2_ITERATIONS,
): Promise<{ envelope: EncryptedVaultEnvelope; derived: DerivedVaultKey }> {
  const derived = await deriveVaultKey(password, undefined, iterations);
  const envelope = await encryptVaultWithKey(payload, derived);
  return { envelope, derived };
}

export function isEncryptedVaultEnvelope(value: unknown): value is EncryptedVaultEnvelope {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    v.format === "takt-vault" &&
    v.version === 2 &&
    typeof v.rev === "number" &&
    Number.isSafeInteger(v.rev) &&
    v.rev >= 1 &&
    v.kdf === "PBKDF2-SHA256" &&
    v.cipher === "AES-256-GCM" &&
    isValidIterations(v.iterations) &&
    typeof v.salt === "string" &&
    v.salt.length > 0 &&
    typeof v.iv === "string" &&
    v.iv.length > 0 &&
    typeof v.ciphertext === "string" &&
    v.ciphertext.length > 0
  );
}

/**
 * Decrypt an AES-256-GCM v2 vault envelope with AAD binding, strict token validation,
 * and optional monotonic revision rollback check.
 */
export async function decryptVault(
  envelope: EncryptedVaultEnvelope,
  password: string,
  minRev = 0,
): Promise<{ payload: VaultPayload; derived: DerivedVaultKey }> {
  if (!isEncryptedVaultEnvelope(envelope)) {
    throw new Error("无效的 Takt v2 加密保险库格式或迭代次数越界");
  }
  let salt: Uint8Array;
  let iv: Uint8Array;
  let ciphertext: Uint8Array;
  try {
    salt = base64ToBytes(envelope.salt);
    iv = base64ToBytes(envelope.iv);
    ciphertext = base64ToBytes(envelope.ciphertext);
  } catch {
    throw new Error("保险库加密字段编码损坏");
  }
  if (iv.length !== 12 || salt.length < 8) {
    throw new Error("保险库盐值或 IV 长度无效");
  }

  const derived = await deriveVaultKey(password, salt, envelope.iterations);
  const aad = buildEnvelopeAad(envelope.iterations, envelope.rev, envelope.salt);

  let decrypted: ArrayBuffer;
  try {
    decrypted = await requireSubtle().decrypt(
      { name: "AES-GCM", iv: new Uint8Array(iv), additionalData: aad },
      derived.key,
      new Uint8Array(ciphertext),
    );
  } catch {
    throw new Error("主密码错误或保险库数据已被篡改");
  }

  let rawParsed: unknown;
  try {
    rawParsed = JSON.parse(new TextDecoder().decode(decrypted));
  } catch {
    throw new Error("解密成功但保险库 JSON 损坏");
  }

  if (!rawParsed || typeof rawParsed !== "object") {
    throw new Error("解密成功但保险库内容格式异常");
  }
  const obj = rawParsed as Record<string, unknown>;
  if (obj.version !== 2 || obj.rev !== envelope.rev) {
    throw new Error("保险库版本或修订号校验失败");
  }
  if (minRev > 0 && envelope.rev < minRev) {
    throw new Error(`检测到保险库版本回滚（远程 rev=${envelope.rev} < 本地 rev=${minRev}）`);
  }

  const tokens = validateTokenList(obj.tokens);
  const payload: VaultPayload = {
    version: 2,
    rev: envelope.rev,
    ...(typeof obj.exportedAt === "number" ? { exportedAt: obj.exportedAt } : {}),
    tokens,
  };

  return { payload, derived };
}
