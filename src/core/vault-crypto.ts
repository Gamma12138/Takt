import type { EncryptedVaultEnvelope, VaultPayload } from "./types";

export const DEFAULT_PBKDF2_ITERATIONS = 600_000;

export function isWebCryptoAvailable(): boolean {
  return Boolean(globalThis.crypto?.subtle);
}

function requireSubtle(): SubtleCrypto {
  if (!globalThis.crypto?.subtle) {
    throw new Error("当前为非 HTTPS 环境，浏览器已禁用 Web Crypto API；请改用 HTTPS（Tailscale / Tunnel）或 localhost 访问");
  }
  return globalThis.crypto.subtle;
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
  const subtle = requireSubtle();
  const actualSalt = salt ? new Uint8Array(salt) : crypto.getRandomValues(new Uint8Array(16));
  const rawPassword = new TextEncoder().encode(password);

  const baseKey = await subtle.importKey("raw", rawPassword, "PBKDF2", false, [
    "deriveKey",
  ]);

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
 * Encrypt vault payload with an already-derived CryptoKey and a fresh 12-byte IV.
 */
export async function encryptVaultWithKey(
  payload: VaultPayload,
  derived: DerivedVaultKey,
): Promise<EncryptedVaultEnvelope> {
  const subtle = requireSubtle();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const encrypted = new Uint8Array(
    await subtle.encrypt({ name: "AES-GCM", iv }, derived.key, plaintext),
  );

  return {
    format: "takt-vault",
    version: 1,
    kdf: "PBKDF2-SHA256",
    iterations: derived.iterations,
    cipher: "AES-256-GCM",
    salt: bytesToBase64(derived.salt),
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
    v.version === 1 &&
    v.kdf === "PBKDF2-SHA256" &&
    v.cipher === "AES-256-GCM" &&
    typeof v.iterations === "number" &&
    typeof v.salt === "string" &&
    typeof v.iv === "string" &&
    typeof v.ciphertext === "string"
  );
}

/**
 * Decrypt an AES-256-GCM vault envelope and return both payload and derived key.
 */
export async function decryptVault(
  envelope: EncryptedVaultEnvelope,
  password: string,
): Promise<{ payload: VaultPayload; derived: DerivedVaultKey }> {
  if (!isEncryptedVaultEnvelope(envelope)) {
    throw new Error("无效的 Takt 加密保险库格式");
  }
  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const ciphertext = base64ToBytes(envelope.ciphertext);
  const derived = await deriveVaultKey(password, salt, envelope.iterations);

  let decrypted: ArrayBuffer;
  try {
    decrypted = await requireSubtle().decrypt(
      { name: "AES-GCM", iv: new Uint8Array(iv) },
      derived.key,
      new Uint8Array(ciphertext),
    );
  } catch {
    throw new Error("主密码错误或保险库数据已损坏");
  }

  const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as VaultPayload;
  if (!parsed || !Array.isArray(parsed.tokens)) {
    throw new Error("解密成功但保险库内容格式异常");
  }

  return { payload: parsed, derived };
}
