import { describe, expect, it } from "vitest";
import { createDemoTokens } from "../src/core/storage";
import {
  decryptVault,
  encryptVault,
  encryptVaultWithKey,
  isEncryptedVaultEnvelope,
  MIN_PBKDF2_ITERATIONS,
  sanitizeToken,
} from "../src/core/vault-crypto";

describe("AES-256-GCM v2 + PBKDF2-SHA256 vault crypto (AAD + rev + schema)", () => {
  const TEST_ITERATIONS = MIN_PBKDF2_ITERATIONS; // 100k: valid lower bound, fast in tests

  it("encrypts and decrypts a v2 vault payload with unique IVs and AAD", async () => {
    const payload = { version: 2 as const, rev: 1, tokens: createDemoTokens() };
    const { envelope, derived } = await encryptVault(payload, "surface-master-pass", TEST_ITERATIONS);

    expect(isEncryptedVaultEnvelope(envelope)).toBe(true);
    expect(envelope.version).toBe(2);
    expect(envelope.rev).toBe(1);
    expect(envelope.cipher).toBe("AES-256-GCM");
    expect(envelope.kdf).toBe("PBKDF2-SHA256");

    const env2 = await encryptVaultWithKey({ ...payload, rev: 2 }, derived);
    expect(env2.iv).not.toBe(envelope.iv);
    expect(env2.ciphertext).not.toBe(envelope.ciphertext);

    const decrypted = await decryptVault(envelope, "surface-master-pass");
    expect(decrypted.payload.rev).toBe(1);
    expect(decrypted.payload.tokens).toHaveLength(payload.tokens.length);
    expect(decrypted.payload.tokens[0]?.secret).toBe(payload.tokens[0]?.secret);
  });

  it("rejects wrong passwords, tampered ciphertexts, tampered AAD rev, and rollbacks", async () => {
    const payload = { version: 2 as const, rev: 5, tokens: createDemoTokens() };
    const { envelope } = await encryptVault(payload, "correct-horse-battery", TEST_ITERATIONS);

    await expect(decryptVault(envelope, "wrong-password")).rejects.toThrow(/主密码错误/);

    const flippedFirst = envelope.ciphertext[0] === "A" ? "B" : "A";
    const tamperedCipher = {
      ...envelope,
      ciphertext: flippedFirst + envelope.ciphertext.slice(1),
    };
    await expect(decryptVault(tamperedCipher, "correct-horse-battery")).rejects.toThrow();

    // Tampering envelope.rev must break GCM AAD verification
    const tamperedRev = { ...envelope, rev: 6 };
    await expect(decryptVault(tamperedRev, "correct-horse-battery")).rejects.toThrow();

    // Rollback detection when minRev > envelope.rev
    await expect(decryptVault(envelope, "correct-horse-battery", 6)).rejects.toThrow(/回滚/);
  });

  it("rejects out-of-bounds PBKDF2 iterations and malformed/XSS token fields", async () => {
    const payload = { version: 2 as const, rev: 1, tokens: createDemoTokens() };
    const { envelope } = await encryptVault(payload, "correct-horse-battery", TEST_ITERATIONS);

    expect(isEncryptedVaultEnvelope({ ...envelope, iterations: 50_000 })).toBe(false);
    expect(isEncryptedVaultEnvelope({ ...envelope, iterations: 50_000_000 })).toBe(false);
    await expect(
      decryptVault({ ...envelope, iterations: 50_000_000 }, "correct-horse-battery"),
    ).rejects.toThrow(/越界|无效/);

    // Schema sanitization blocks XSS injection in algorithm/digits/period and missing strings
    expect(
      sanitizeToken({
        id: "1",
        issuer: "Test",
        account: "a@b",
        secret: "JBSWY3DPEHPK3PXP",
        algorithm: 'SHA-1</span><img onerror="alert(1)">',
        digits: 6,
        period: 30,
        tag: "Dev",
        pinned: false,
        createdAt: 1,
      }),
    ).toBeNull();

    expect(
      sanitizeToken({
        id: "1",
        issuer: "Test",
        account: "a@b",
        secret: "JBSWY3DPEHPK3PXP",
        algorithm: "SHA-1",
        digits: 6,
        period: 30,
        tag: null, // missing string tag
        pinned: false,
        createdAt: 1,
      }),
    ).toBeNull();
  });
});
