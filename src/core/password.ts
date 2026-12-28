export type PasswordStrengthLevel = 0 | 1 | 2 | 3 | 4;

export interface PasswordStrength {
  level: PasswordStrengthLevel;
  labelKey: "pwStrengthEmpty" | "pwStrengthWeak" | "pwStrengthFair" | "pwStrengthStrong" | "pwStrengthMax";
}

/**
 * Evaluate master password strength across length and character diversity.
 */
export function evaluatePasswordStrength(password: string): PasswordStrength {
  if (!password) {
    return { level: 0, labelKey: "pwStrengthEmpty" };
  }
  if (password.length < 4) {
    return { level: 1, labelKey: "pwStrengthWeak" };
  }

  let score = 0;
  if (password.length >= 8) score += 1;
  if (password.length >= 12) score += 1;
  if (password.length >= 16) score += 1;

  let classes = 0;
  if (/[a-z]/.test(password)) classes += 1;
  if (/[A-Z]/.test(password)) classes += 1;
  if (/\d/.test(password)) classes += 1;
  if (/[^A-Za-z0-9]/.test(password)) classes += 1;

  if (classes >= 2) score += 1;
  if (classes >= 3) score += 1;
  if (classes >= 4) score += 1;

  if (score <= 1) return { level: 1, labelKey: "pwStrengthWeak" };
  if (score <= 2) return { level: 2, labelKey: "pwStrengthFair" };
  if (score <= 4) return { level: 3, labelKey: "pwStrengthStrong" };
  return { level: 4, labelKey: "pwStrengthMax" };
}
