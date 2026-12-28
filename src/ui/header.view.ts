import { isWebCryptoAvailable } from "../core/vault.crypto";
import type { Locale } from "../core/types";
import { t } from "../i18n";
import type { AppState } from "../state/store";
import { icons } from "./icons";

export function renderInsecureBanner(loc: Locale): string {
  if (isWebCryptoAvailable()) return "";
  return `
    <div class="insecure-banner" role="alert" data-insecure-banner>
      <div class="insecure-head">
        <span class="led-dot is-warn" aria-hidden="true"></span>
        <strong>${t(loc, "insecureTitle")}</strong>
      </div>
      <p class="insecure-desc">${t(loc, "insecureDesc")}</p>
    </div>
  `;
}

export function renderHeader(state: AppState): string {
  const loc = state.preferences.locale;
  const isEncrypted = state.vaultMode === "encrypted";
  const isDark = state.preferences.theme === "dark";

  const statusLedClass = state.locked
    ? "led-dot is-secure"
    : isEncrypted
      ? "led-dot is-local"
      : "led-dot is-warn";

  const baseStatus = state.locked
    ? t(loc, "statusLocked")
    : isEncrypted
      ? t(loc, "statusEncrypted")
      : t(loc, "statusLocal");

  const syncSuffix =
    state.sync.available && state.sync.enabled && !state.locked
      ? state.sync.status === "conflict"
        ? ` · ${t(loc, "syncStatusConflict")}`
        : state.sync.status === "syncing"
          ? ` · ${t(loc, "syncStatusSyncing")}`
          : state.sync.version > 0
            ? ` · v${state.sync.version}`
            : ""
      : "";

  const statusLabel = `${baseStatus}${syncSuffix}`;

  const segments = Array.from(
    { length: 30 },
    (_, i) => `<span class="chrono-seg" data-chrono-seg="${i}"></span>`,
  ).join("");

  return `
    <header class="bezel-header" role="banner">
      <div class="brand-plate">
        <div class="model-badge" aria-hidden="true">TK-01</div>
        <div class="brand-meta">
          <div class="brand-name">TAKT</div>
          <div class="brand-status">
            <span class="${statusLedClass}" aria-hidden="true"></span>
            <span>${statusLabel}</span>
          </div>
        </div>
      </div>

      <div class="master-chrono">
        <div class="chrono-top">
          <span class="mono-micro">${t(loc, "utcSync")}</span>
          <span class="chrono-utc" data-chrono-utc>--:--:--</span>
          <span class="chrono-rem" data-chrono-rem>30S · 30s</span>
        </div>
        <div class="chrono-track" data-chrono-track>${segments}</div>
      </div>

      <div class="header-actions">
        <button
          type="button"
          class="hw-btn desktop-only"
          data-action="toggle-locale"
          title="${t(loc, "langToggleTitle")}"
          aria-label="${t(loc, "langToggleTitle")}"
        >
          <span>${loc === "zh" ? "EN" : "中"}</span>
        </button>

        <button
          type="button"
          class="hw-btn desktop-only"
          data-action="toggle-theme"
          title="${t(loc, "themeToggleTitle")}"
          aria-label="${t(loc, "themeToggleTitle")}"
        >
          ${isDark ? icons.sun(14) : icons.moon(14)}
          <span class="btn-label">${isDark ? t(loc, "themeLight") : t(loc, "themeDark")}</span>
        </button>

        ${
          !state.locked
            ? `<button
                type="button"
                class="hw-btn ${isEncrypted ? "is-armed" : ""}"
                data-action="open-vault"
                title="${t(loc, "vaultBtnTitle")}"
                aria-label="${t(loc, "vaultBtnTitle")}"
              >
                ${icons.settings(14)}
                <span class="btn-label">${t(loc, "vaultBtn")}</span>
              </button>`
            : ""
        }

        ${
          isEncrypted && !state.locked
            ? `<button
                type="button"
                class="hw-btn"
                data-action="lock-vault"
                title="${t(loc, "lockBtnTitle")}"
              >
                ${icons.lock(14)}
                <span class="btn-label">${t(loc, "lockBtn")}</span>
              </button>`
            : ""
        }

        ${
          !state.locked
            ? `<button
                type="button"
                class="hw-btn is-primary"
                data-action="open-add"
                title="${t(loc, "addBtnTitle")}"
                aria-label="${t(loc, "addBtn")}"
              >
                ${icons.plus(14)}
                <span class="btn-label">${t(loc, "addBtn")}</span>
              </button>`
            : ""
        }
      </div>
    </header>
  `;
}

export function updateMasterChronometer(root: ParentNode, nowMs: number): void {
  const periodMs = 30_000;
  const elapsedMs = nowMs % periodMs;
  const remainingMs = periodMs - elapsedMs;
  const activeCount = Math.ceil((remainingMs / periodMs) * 30);
  const isUrgent = remainingMs <= 5_000;
  const isWarn = !isUrgent && remainingMs <= 8_000;

  const utcEl = root.querySelector<HTMLElement>("[data-chrono-utc]");
  if (utcEl) {
    const d = new Date(nowMs);
    const hh = String(d.getUTCHours()).padStart(2, "0");
    const mm = String(d.getUTCMinutes()).padStart(2, "0");
    const ss = String(d.getUTCSeconds()).padStart(2, "0");
    utcEl.textContent = `${hh}:${mm}:${ss}`;
  }

  const remSec = Math.ceil(remainingMs / 1000);
  const remEl = root.querySelector<HTMLElement>("[data-chrono-rem]");
  if (remEl) {
    remEl.textContent = `30S · ${remSec}s`;
    remEl.classList.toggle("is-warn", isWarn || isUrgent);
    remEl.classList.remove("is-urgent");
  }

  const track = root.querySelector<HTMLElement>("[data-chrono-track]");
  if (track) {
    track.classList.toggle("is-warn", isWarn || isUrgent);
    track.classList.remove("is-urgent");
    const segs = track.children;
    for (let i = 0; i < segs.length; i++) {
      segs[i]?.classList.toggle("is-lit", i < activeCount);
    }
  }
}
