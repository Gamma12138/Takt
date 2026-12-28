import { describe, expect, it } from "vitest";
import { decodeBase32, encodeBase32 } from "../src/core/base32";
import { formatTotpCode, generateCurrentAndNext, generateTotpFromBytes } from "../src/core/totp";

const enc = new TextEncoder();

// Official RFC 6238 Appendix B ASCII seeds
const SEED_SHA1 = enc.encode("12345678901234567890");
const SEED_SHA256 = enc.encode("12345678901234567890123456789012");
const SEED_SHA512 = enc.encode(
  "1234567890123456789012345678901234567890123456789012345678901234",
);

const RFC6238_VECTORS: Array<{
  timeSec: number;
  sha1: string;
  sha256: string;
  sha512: string;
}> = [
  { timeSec: 59, sha1: "94287082", sha256: "46119246", sha512: "90693936" },
  { timeSec: 1111111109, sha1: "07081804", sha256: "68084774", sha512: "25091201" },
  { timeSec: 1111111111, sha1: "14050471", sha256: "67062674", sha512: "99943326" },
  { timeSec: 1234567890, sha1: "89005924", sha256: "91819424", sha512: "93441116" },
  { timeSec: 2000000000, sha1: "69279037", sha256: "90698825", sha512: "38618901" },
  { timeSec: 20000000000, sha1: "65353130", sha256: "77737706", sha512: "47863826" },
];

describe("RFC 4648 Base32 codec", () => {
  it("decodes lowercase, spaced, hyphenated, and padded secrets", () => {
    const bytes = decodeBase32("jbsw-y3dp ehpk 3pxp====");
    expect(Array.from(bytes)).toEqual([0x48, 0x65, 0x6c, 0x6c, 0x6f, 0x21, 0xde, 0xad, 0xbe, 0xef]);
    expect(encodeBase32(bytes)).toBe("JBSWY3DPEHPK3PXP");
  });

  it("rejects empty and invalid Base32 characters", () => {
    expect(() => decodeBase32("   ")).toThrow();
    expect(() => decodeBase32("JBSWY3DP0189")).toThrow(/无效 Base32/);
  });
});

describe("RFC 6238 Appendix B TOTP vectors", () => {
  for (const v of RFC6238_VECTORS) {
    it(`matches SHA-1 / SHA-256 / SHA-512 at T=${v.timeSec}`, async () => {
      const ms = v.timeSec * 1000;
      await expect(generateTotpFromBytes(SEED_SHA1, ms, "SHA-1", 8, 30)).resolves.toBe(v.sha1);
      await expect(generateTotpFromBytes(SEED_SHA256, ms, "SHA-256", 8, 30)).resolves.toBe(
        v.sha256,
      );
      await expect(generateTotpFromBytes(SEED_SHA512, ms, "SHA-512", 8, 30)).resolves.toBe(
        v.sha512,
      );
    });
  }
});

describe("generateCurrentAndNext & formatting", () => {
  it("computes consecutive current/next codes across a 30s boundary", async () => {
    const token = {
      secret: encodeBase32(SEED_SHA1),
      algorithm: "SHA-1" as const,
      digits: 8 as const,
      period: 30,
    };
    const at59 = await generateCurrentAndNext(token, 59_000);
    const at60 = await generateCurrentAndNext(token, 60_000);
    expect(at59.current).toBe("94287082");
    expect(at59.next).toBe(at60.current);
    expect(at59.remainingSeconds).toBe(1);
    expect(at60.remainingSeconds).toBe(30);
  });

  it("formats 6-digit and 8-digit codes cleanly", () => {
    expect(formatTotpCode("482910")).toBe("482 910");
    expect(formatTotpCode("94287082")).toBe("9428 7082");
  });
});
