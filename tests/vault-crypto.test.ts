import { describe, expect, it } from "vitest";
import { createDemoTokens } from "../src/core/storage";
import {
  decryptVault,
  encryptVault,
  encryptVaultWithKey,
  isEncryptedVaultEnvelope,
} from "../src/core/vault-crypto";

describe("AES-256-GCM + PBKDF2-SHA256 vault crypto", () => {
  const TEST_ITERATIONS = 10_000; // Fast for unit test while testing real PBKDF2+AES-GCM

  it("encrypts and decrypts a full vault payload with unique IVs per save", async () => {
    const payload = { version: 1 as const, tokens: createDemoTokens() };
    const { envelope, derived } = await encryptVault(payload, "surface-master-pass", TEST_ITERATIONS);

    expect(isEncryptedVaultEnvelope(envelope)).toBe(true);
    expect(envelope.cipher).toBe("AES-256-GCM");
    expect(envelope.kdf).toBe("PBKDF2-SHA256");

    const env2 = await encryptVaultWithKey(payload, derived);
    expect(env2.iv).not.toBe(envelope.iv);
    expect(env2.ciphertext).not.toBe(envelope.ciphertext);

    const decrypted = await decryptVault(envelope, "surface-master-pass");
    expect(decrypted.payload.tokens).toHaveLength(payload.tokens.length);
    expect(decrypted.payload.tokens[0]?.secret).toBe(payload.tokens[0]?.secret);
  });

  it("rejects wrong passwords and tampered ciphertexts", async () => {
    const payload = { version: 1 as const, tokens: createDemoTokens() };
    const { envelope } = await encryptVault(payload, "correct-horse-battery", TEST_ITERATIONS);

    await expect(decryptVault(envelope, "wrong-password")).rejects.toThrow(/主密码错误/);

    const flippedFirst = envelope.ciphertext[0] === "A" ? "B" : "A";
    const tampered = {
      ...envelope,
      ciphertext: flippedFirst + envelope.ciphertext.slice(1),
    };
    await expect(decryptVault(tampered, "correct-horse-battery")).rejects.toThrow();
  });
});
