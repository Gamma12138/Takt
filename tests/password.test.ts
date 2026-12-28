import { describe, expect, it } from "vitest";
import { evaluatePasswordStrength } from "../src/core/password";

describe("evaluatePasswordStrength", () => {
  it("classifies empty, weak, fair, strong, and max passwords", () => {
    expect(evaluatePasswordStrength("").level).toBe(0);
    expect(evaluatePasswordStrength("123").level).toBe(1);
    expect(evaluatePasswordStrength("abcd").level).toBe(1);
    expect(evaluatePasswordStrength("abcdefgh1").level).toBe(2);
    expect(evaluatePasswordStrength("TaktVault2026").level).toBe(3);
    expect(evaluatePasswordStrength("TaktVault2026!").level).toBe(4);
  });
});
