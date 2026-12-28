import { describe, expect, it } from "vitest";
import { t } from "../src/i18n";
import { en } from "../src/i18n/en";
import { zh } from "../src/i18n/zh";

describe("i18n dictionaries (zh / en)", () => {
  it("has complete key parity and non-empty values", () => {
    const zhKeys = Object.keys(zh).sort();
    const enKeys = Object.keys(en).sort();
    expect(enKeys).toEqual(zhKeys);

    for (const key of zhKeys) {
      const zv = zh[key as keyof typeof zh].trim();
      const ev = en[key as keyof typeof en].trim();
      expect(zv.length).toBeGreaterThan(0);
      expect(ev.length).toBeGreaterThan(0);
      // Avoid trailing full-width Chinese periods ("。") in short UI microcopy
      expect(zv.endsWith("。")).toBe(false);
    }
  });

  it("interpolates named parameters cleanly", () => {
    expect(t("zh", "toastAddedMany", { n: 3 })).toBe("已导入 3 个令牌");
    expect(t("en", "toastAddedMany", { n: 3 })).toBe("Imported 3 tokens");
    expect(t("en", "deleteConfirm", { issuer: "GitHub", account: "a@b" })).toBe(
      'Delete "GitHub (a@b)"?',
    );
  });
});
