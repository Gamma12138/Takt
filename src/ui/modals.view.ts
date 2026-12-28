import { buildOtpAuthUri } from "../core/otpauth";
import { DEFAULT_TAG_SUGGESTIONS } from "../core/tags";
import type { Locale, TotpToken } from "../core/types";
import { isWebCryptoAvailable } from "../core/vault.crypto";
import { t } from "../i18n";
import type { AppState } from "../state/store";
import { escapeHtml, icons } from "./icons";

export function renderAddEditModal(
  editToken: TotpToken | null,
  existingTags: string[],
  loc: Locale,
): string {
  const isEdit = Boolean(editToken);
  const tagSuggestions = [...new Set([...DEFAULT_TAG_SUGGESTIONS, ...existingTags])];
  const datalistOpts = tagSuggestions
    .map((tag) => `<option value="${escapeHtml(tag)}"></option>`)
    .join("");

  return `
    <dialog class="hw-dialog" id="token-dialog" aria-labelledby="token-dialog-title">
      <div class="dialog-head">
        <div>
          <div class="mono-micro">${isEdit ? t(loc, "editEyebrow") : t(loc, "addEyebrow")}</div>
          <h2 id="token-dialog-title" class="dialog-title">${isEdit ? t(loc, "editModalTitle") : t(loc, "addModalTitle")}</h2>
        </div>
        <button type="button" class="icon-btn" data-close-dialog aria-label="${t(loc, "close")}">${icons.close(16)}</button>
      </div>

      ${
        !isEdit
          ? `<div class="dialog-tabs" role="tablist">
              <button type="button" class="tab-btn is-active" data-modal-tab="qr" role="tab">${t(loc, "tabQr")}</button>
              <button type="button" class="tab-btn" data-modal-tab="uri" role="tab">${t(loc, "tabUri")}</button>
              <button type="button" class="tab-btn" data-modal-tab="manual" role="tab">${t(loc, "tabManual")}</button>
            </div>`
          : ""
      }

      <div class="dialog-body">
        <form class="tab-pane ${isEdit ? "is-active" : ""}" data-tab-pane="manual" data-form="save-token">
          <input type="hidden" name="id" value="${escapeHtml(editToken?.id ?? "")}" />

          <div class="field-row">
            <label class="field-group">
              <span class="field-label">${t(loc, "fieldIssuer")}</span>
              <input
                type="text"
                name="issuer"
                class="hw-input"
                placeholder="${t(loc, "fieldIssuerPlaceholder")}"
                value="${escapeHtml(editToken?.issuer ?? "")}"
                required
              />
            </label>
            <label class="field-group">
              <span class="field-label">${t(loc, "fieldTag")}</span>
              <input
                type="text"
                name="tag"
                class="hw-input"
                list="takt-tag-list"
                placeholder="${t(loc, "fieldTagPlaceholder")}"
                value="${escapeHtml(editToken?.tag ?? "General")}"
              />
              <datalist id="takt-tag-list">${datalistOpts}</datalist>
            </label>
          </div>

          <label class="field-group">
            <span class="field-label">${t(loc, "fieldAccount")}</span>
            <input
              type="text"
              name="account"
              class="hw-input"
              placeholder="${t(loc, "fieldAccountPlaceholder")}"
              value="${escapeHtml(editToken?.account ?? "")}"
            />
          </label>

          <label class="field-group">
            <span class="field-label">${t(loc, "fieldSecret")}</span>
            <input
              type="text"
              name="secret"
              class="hw-input is-mono"
              placeholder="${t(loc, "fieldSecretPlaceholder")}"
              value="${escapeHtml(editToken?.secret ?? "")}"
              autocomplete="off"
              spellcheck="false"
              required
            />
          </label>

          <div class="field-row is-three">
            <label class="field-group">
              <span class="field-label">${t(loc, "fieldAlgorithm")}</span>
              <select name="algorithm" class="hw-input is-mono">
                <option value="SHA-1" ${!editToken || editToken.algorithm === "SHA-1" ? "selected" : ""}>SHA-1</option>
                <option value="SHA-256" ${editToken?.algorithm === "SHA-256" ? "selected" : ""}>SHA-256</option>
                <option value="SHA-512" ${editToken?.algorithm === "SHA-512" ? "selected" : ""}>SHA-512</option>
              </select>
            </label>
            <label class="field-group">
              <span class="field-label">${t(loc, "fieldDigits")}</span>
              <select name="digits" class="hw-input is-mono">
                <option value="6" ${!editToken || editToken.digits === 6 ? "selected" : ""}>${t(loc, "digits6")}</option>
                <option value="8" ${editToken?.digits === 8 ? "selected" : ""}>${t(loc, "digits8")}</option>
              </select>
            </label>
            <label class="field-group">
              <span class="field-label">${t(loc, "fieldPeriod")}</span>
              <input
                type="number"
                name="period"
                class="hw-input is-mono"
                min="5"
                max="300"
                value="${escapeHtml(String(editToken?.period ?? 30))}"
              />
            </label>
          </div>

          <div class="live-preview-strip" data-live-preview>
            <span class="mono-micro">${t(loc, "livePreview")}</span>
            <span class="preview-digits" data-preview-digits>--- ---</span>
          </div>

          <p class="form-error" data-manual-error role="alert" hidden></p>

          <div class="dialog-foot">
            <button type="button" class="hw-btn" data-close-dialog>${t(loc, "cancel")}</button>
            <button type="submit" class="hw-btn is-primary">
              ${icons.check(14)}
              <span>${isEdit ? t(loc, "saveChanges") : t(loc, "addSubmit")}</span>
            </button>
          </div>
        </form>

        <form class="tab-pane" data-tab-pane="uri" data-form="import-uri">
          <label class="field-group">
            <span class="field-label">${t(loc, "uriLabel")}</span>
            <textarea
              name="uriText"
              class="hw-input is-mono"
              rows="5"
              placeholder="otpauth://totp/GitHub:alice?secret=JBSWY3DPEHPK3PXP&issuer=GitHub"
              spellcheck="false"
            ></textarea>
          </label>
          <label class="field-group">
            <span class="field-label">${t(loc, "uriTagLabel")}</span>
            <input type="text" name="tag" class="hw-input" list="takt-tag-list" placeholder="${t(loc, "uriTagPlaceholder")}" value="" />
          </label>
          <p class="form-error" data-uri-error role="alert" hidden></p>
          <div class="dialog-foot">
            <button type="button" class="hw-btn" data-close-dialog>${t(loc, "cancel")}</button>
            <button type="submit" class="hw-btn is-primary">${icons.plus(14)}<span>${t(loc, "uriSubmit")}</span></button>
          </div>
        </form>

        <div class="tab-pane ${!isEdit ? "is-active" : ""}" data-tab-pane="qr">
          <div class="qr-dropzone" data-qr-dropzone>
            <input type="file" accept="image/*" class="sr-only" id="qr-image-input" data-qr-file-input />
            <div class="qr-actions-row">
              <label for="qr-image-input" class="hw-btn is-primary">
                ${icons.upload(14)}
                <span>${t(loc, "qrUpload")}</span>
              </label>
              <button type="button" class="hw-btn" data-action="toggle-camera-scan">
                ${icons.camera(14)}
                <span data-camera-btn-label>${t(loc, "qrCamStart")}</span>
              </button>
            </div>
            <p class="hint-text">${t(loc, "qrHint")}</p>
          </div>

          <div class="camera-stage" data-camera-stage hidden>
            <video class="camera-video" data-camera-video muted playsinline></video>
            <div class="camera-reticle" aria-hidden="true"></div>
          </div>

          <p class="form-error" data-qr-error role="alert" hidden></p>
          <div class="dialog-foot">
            <button type="button" class="hw-btn" data-close-dialog>${t(loc, "close")}</button>
          </div>
        </div>
      </div>
    </dialog>
  `;
}

export function renderQrExportModal(token: TotpToken, svgMarkup: string, loc: Locale): string {
  const uri = buildOtpAuthUri(token);
  return `
    <dialog class="hw-dialog is-narrow" id="qr-export-dialog" aria-labelledby="qr-export-title">
      <div class="dialog-head">
        <div>
          <div class="mono-micro">${t(loc, "exportEyebrow")}</div>
          <h2 id="qr-export-title" class="dialog-title">${escapeHtml(token.issuer)}</h2>
        </div>
        <button type="button" class="icon-btn" data-close-dialog aria-label="${t(loc, "close")}">${icons.close(16)}</button>
      </div>

      <div class="dialog-body qr-export-body">
        <p class="export-account">${escapeHtml(token.account)} · <span class="mono-inline">${escapeHtml(String(token.algorithm))} · ${escapeHtml(String(token.digits))}D · ${escapeHtml(String(token.period))}S</span></p>
        <div class="qr-frame">${svgMarkup}</div>
        <p class="hint-text">${t(loc, "exportHint")}</p>

        <div class="uri-secret-box">
          <input
            type="password"
            id="export-uri-field"
            name="exportUri"
            class="hw-input is-mono"
            value="${escapeHtml(uri)}"
            readonly
            data-export-uri-input
          />
          <button type="button" class="icon-btn" data-action="toggle-export-uri" title="${t(loc, "toggleUri")}" aria-label="${t(loc, "toggleUri")}">
            ${icons.eye(15)}
          </button>
        </div>

        <div class="dialog-foot">
          <button type="button" class="hw-btn" data-close-dialog>${t(loc, "close")}</button>
          <button type="button" class="hw-btn is-primary" data-action="copy-export-uri" data-uri="${escapeHtml(uri)}">
            ${icons.copy(14)}
            <span>${t(loc, "copyUri")}</span>
          </button>
        </div>
      </div>
    </dialog>
  `;
}

export function renderVaultModal(state: AppState): string {
  const loc = state.preferences.locale;
  const isEncrypted = state.vaultMode === "encrypted";
  const autoLock = state.preferences.autoLockMinutes;
  const sync = state.sync;
  const cryptoOk = isWebCryptoAvailable();

  const syncTag = !sync.enabled
    ? t(loc, "syncStatusOff")
    : sync.status === "conflict"
      ? t(loc, "syncStatusConflict")
      : sync.status === "syncing"
        ? t(loc, "syncStatusSyncing")
        : sync.status === "error"
          ? t(loc, "syncStatusError")
          : t(loc, "syncStatusSynced", { v: sync.version });

  const syncTagTone = !sync.enabled
    ? ""
    : sync.status === "error" || sync.status === "conflict"
      ? "is-danger"
      : sync.status === "synced"
        ? "is-ok"
        : "is-secure";

  const syncedTimeHint =
    sync.enabled && sync.status === "synced" && sync.lastSyncedAt
      ? `<p class="hint-text">${escapeHtml(syncTag)} · ${new Date(sync.lastSyncedAt).toLocaleTimeString()}</p>`
      : "";

  const syncSection = sync.available
    ? `<section class="vault-section">
        <div class="vault-section-head">
          <div>
            <h3 class="vault-section-title">${t(loc, "syncTitle")}</h3>
            ${
              !isEncrypted && !sync.enabled
                ? `<p class="hint-text">${t(loc, "syncNeedEnc")}</p>`
                : syncedTimeHint
            }
          </div>
          <span class="status-tag ${syncTagTone}" data-sync-status-tag>${syncTag}</span>
        </div>

        ${
          !sync.enabled
            ? `<form class="stack-form" data-form="enable-sync">
                <label class="field-group">
                  <span class="field-label">${t(loc, "syncTokenLabel")}</span>
                  <div class="password-wrap">
                    <input
                      type="password"
                      name="syncToken"
                      class="hw-input is-mono"
                      placeholder="${t(loc, "syncTokenPlaceholder")}"
                      minlength="12"
                      required
                    />
                    <button type="button" class="icon-btn" data-action="toggle-pw-visibility" aria-label="${t(loc, "toggleUri")}">${icons.eye(14)}</button>
                  </div>
                </label>
                <p class="form-error" data-sync-error role="alert" hidden></p>
                <div class="inline-actions">
                  ${
                    isEncrypted
                      ? `<button type="submit" class="hw-btn is-primary" data-sync-submit>${t(loc, "syncEnableBtn")}</button>`
                      : ""
                  }
                  ${
                    sync.serverHasVault
                      ? `<button type="button" class="hw-btn ${!isEncrypted ? "is-primary" : ""}" data-action="pull-initial-sync">${t(loc, "syncPullInitBtn")}</button>`
                      : ""
                  }
                </div>
              </form>`
            : `<div class="stack-form">
                ${
                  sync.status === "error"
                    ? `<p class="form-error" data-sync-error role="alert">${escapeHtml(sync.lastError || t(loc, "syncStatusError"))}</p>`
                    : `<p class="form-error" data-sync-error role="alert" hidden></p>`
                }
                ${
                  sync.status === "conflict"
                    ? `<p class="form-error">${t(loc, "syncConflictHint", { v: sync.remoteVersion })}</p>
                       <div class="inline-actions">
                         <button type="button" class="hw-btn is-primary" data-action="sync-use-remote">${t(loc, "syncUseRemoteBtn")}</button>
                         <button type="button" class="hw-btn" data-action="sync-force-local">${t(loc, "syncForceLocalBtn")}</button>
                       </div>`
                    : `<div class="inline-actions">
                         <button type="button" class="hw-btn is-primary" data-action="sync-now">${t(loc, "syncNowBtn")}</button>
                         <button type="button" class="hw-btn" data-action="disable-sync">${t(loc, "syncDisableBtn")}</button>
                       </div>`
                }
              </div>`
        }
      </section>`
    : "";

  return `
    <dialog class="hw-dialog" id="vault-dialog" aria-labelledby="vault-dialog-title">
      <div class="dialog-head">
        <div>
          <div class="mono-micro">${t(loc, "vaultEyebrow")}</div>
          <h2 id="vault-dialog-title" class="dialog-title">${t(loc, "vaultModalTitle")}</h2>
        </div>
        <button type="button" class="icon-btn" data-close-dialog aria-label="${t(loc, "close")}">${icons.close(16)}</button>
      </div>

      <div class="dialog-body vault-sections">
        ${syncSection}
        <section class="vault-section">
          <div class="vault-section-head">
            <div>
              <h3 class="vault-section-title">${t(loc, "encTitle")}</h3>
              <p class="hint-text">${isEncrypted ? t(loc, "encDescOn") : t(loc, "encDescOff")}</p>
            </div>
            <span class="status-tag ${isEncrypted ? "is-secure" : ""}">
              ${isEncrypted ? t(loc, "encTagOn") : t(loc, "encTagOff")}
            </span>
          </div>

          ${
            !cryptoOk
              ? `<p class="form-error" role="alert">${t(loc, "insecureDesc")}</p>`
              : !isEncrypted
                ? `<form class="stack-form" data-form="enable-encryption">
                    <div class="field-row">
                      <label class="field-group">
                        <span class="field-label">${t(loc, "pwSet")}</span>
                        <div class="password-wrap">
                          <input type="password" name="password" class="hw-input" minlength="4" required autocomplete="new-password" />
                          <button type="button" class="icon-btn" data-action="toggle-pw-visibility" aria-label="${t(loc, "toggleUri")}">${icons.eye(14)}</button>
                        </div>
                      </label>
                      <label class="field-group">
                        <span class="field-label">${t(loc, "pwConfirm")}</span>
                        <div class="password-wrap">
                          <input type="password" name="confirm" class="hw-input" minlength="4" required autocomplete="new-password" />
                          <button type="button" class="icon-btn" data-action="toggle-pw-visibility" aria-label="${t(loc, "toggleUri")}">${icons.eye(14)}</button>
                        </div>
                      </label>
                    </div>
                    <div class="pw-feedback" data-pw-feedback>
                      <div class="pw-strength-row">
                        <div class="pw-meter-track" data-pw-meter data-level="0">
                          <span class="pw-seg"></span><span class="pw-seg"></span><span class="pw-seg"></span><span class="pw-seg"></span>
                        </div>
                        <span class="pw-strength-label" data-pw-strength-label>${t(loc, "pwStrengthEmpty")}</span>
                      </div>
                      <span class="pw-match-line" data-pw-match-status aria-live="polite"></span>
                    </div>
                    <p class="form-error" data-vault-error role="alert" hidden></p>
                    <button type="submit" class="hw-btn is-primary" data-pw-submit disabled>${icons.lock(14)}<span>${t(loc, "pwEnableBtn")}</span></button>
                  </form>`
                : `<div class="encrypted-controls">
                    <form class="stack-form" data-form="change-password">
                      <div class="field-row is-three">
                        <label class="field-group">
                          <span class="field-label">${t(loc, "pwCurrent")}</span>
                          <div class="password-wrap">
                            <input type="password" name="current" class="hw-input" required autocomplete="current-password" />
                            <button type="button" class="icon-btn" data-action="toggle-pw-visibility" aria-label="${t(loc, "toggleUri")}">${icons.eye(14)}</button>
                          </div>
                        </label>
                        <label class="field-group">
                          <span class="field-label">${t(loc, "pwNew")}</span>
                          <div class="password-wrap">
                            <input type="password" name="next" class="hw-input" minlength="4" required autocomplete="new-password" />
                            <button type="button" class="icon-btn" data-action="toggle-pw-visibility" aria-label="${t(loc, "toggleUri")}">${icons.eye(14)}</button>
                          </div>
                        </label>
                        <label class="field-group">
                          <span class="field-label">${t(loc, "pwConfirm")}</span>
                          <div class="password-wrap">
                            <input type="password" name="confirm" class="hw-input" minlength="4" required autocomplete="new-password" />
                            <button type="button" class="icon-btn" data-action="toggle-pw-visibility" aria-label="${t(loc, "toggleUri")}">${icons.eye(14)}</button>
                          </div>
                        </label>
                      </div>
                      <div class="pw-feedback" data-pw-feedback>
                        <div class="pw-strength-row">
                          <div class="pw-meter-track" data-pw-meter data-level="0">
                            <span class="pw-seg"></span><span class="pw-seg"></span><span class="pw-seg"></span><span class="pw-seg"></span>
                          </div>
                          <span class="pw-strength-label" data-pw-strength-label>${t(loc, "pwStrengthEmpty")}</span>
                        </div>
                        <span class="pw-match-line" data-pw-match-status aria-live="polite"></span>
                      </div>
                      <p class="form-error" data-vault-error role="alert" hidden></p>
                      <div class="inline-actions">
                        <button type="submit" class="hw-btn is-primary" data-pw-submit disabled>${t(loc, "pwUpdateBtn")}</button>
                        <button type="button" class="hw-btn" data-action="disable-encryption">${t(loc, "pwDisableBtn")}</button>
                      </div>
                    </form>
                  </div>`
          }
        </section>

        <section class="vault-section">
          <h3 class="vault-section-title">${t(loc, "prefTitle")}</h3>
          <div class="pref-row">
            <span class="pref-label">${t(loc, "prefTheme")}</span>
            <div class="seg-switch" role="group" aria-label="${t(loc, "prefTheme")}">
              <button
                type="button"
                class="seg-option ${state.preferences.theme === "light" ? "is-active" : ""}"
                data-pref-theme="light"
                aria-pressed="${state.preferences.theme === "light"}"
              >${icons.sun(13)}<span>${t(loc, "themeLight")}</span></button>
              <button
                type="button"
                class="seg-option ${state.preferences.theme === "dark" ? "is-active" : ""}"
                data-pref-theme="dark"
                aria-pressed="${state.preferences.theme === "dark"}"
              >${icons.moon(13)}<span>${t(loc, "themeDark")}</span></button>
            </div>
          </div>
          <div class="pref-row">
            <span class="pref-label">${t(loc, "prefLang")}</span>
            <div class="seg-switch" role="group" aria-label="${t(loc, "prefLang")}">
              <button
                type="button"
                class="seg-option ${loc === "zh" ? "is-active" : ""}"
                data-pref-locale="zh"
                aria-pressed="${loc === "zh"}"
              >中文</button>
              <button
                type="button"
                class="seg-option ${loc === "en" ? "is-active" : ""}"
                data-pref-locale="en"
                aria-pressed="${loc === "en"}"
              >EN</button>
            </div>
          </div>
          <div class="pref-row">
            <label class="pref-label" for="autolock-select">${t(loc, "prefAutoLock")}</label>
            <select id="autolock-select" class="hw-input is-compact" data-pref-autolock>
              <option value="0" ${autoLock === 0 ? "selected" : ""}>${t(loc, "autoLockOff")}</option>
              <option value="0.5" ${autoLock === 0.5 ? "selected" : ""}>${t(loc, "autoLockSec", { n: 30 })}</option>
              <option value="1" ${autoLock === 1 ? "selected" : ""}>${t(loc, "autoLockMin", { n: 1 })}</option>
              <option value="5" ${autoLock === 5 ? "selected" : ""}>${t(loc, "autoLockMin", { n: 5 })}</option>
              <option value="15" ${autoLock === 15 ? "selected" : ""}>${t(loc, "autoLockMin", { n: 15 })}</option>
            </select>
          </div>
          <div class="pref-row">
            <label class="pref-label" for="nextcode-toggle">${t(loc, "prefShowNext")}</label>
            <input
              id="nextcode-toggle"
              type="checkbox"
              class="hw-switch"
              data-pref-nextcode
              ${state.preferences.showNextCode ? "checked" : ""}
            />
          </div>
        </section>

        <section class="vault-section">
          <h3 class="vault-section-title">${t(loc, "backupTitle")}</h3>
          <div class="backup-actions">
            <button type="button" class="hw-btn is-primary" data-action="export-encrypted">
              ${icons.download(14)}
              <span>${t(loc, "backupExportEnc")}</span>
            </button>
            <button type="button" class="hw-btn" data-action="export-uris">
              ${icons.download(14)}
              <span>${t(loc, "backupExportUri")}</span>
            </button>
            <label class="hw-btn">
              ${icons.upload(14)}
              <span>${t(loc, "backupImport")}</span>
              <input type="file" accept=".json,.txt" class="sr-only" data-backup-file-input />
            </label>
          </div>
        </section>

        <section class="vault-section">
          <div class="pref-row">
            <h3 class="vault-section-title">${t(loc, "dangerTitle")}</h3>
            <button type="button" class="hw-btn is-danger" data-action="reset-vault">${t(loc, "dangerBtn")}</button>
          </div>
        </section>
      </div>
    </dialog>
  `;
}

export function renderTokenActionsModal(token: TotpToken, loc: Locale): string {
  return `
    <dialog class="hw-dialog is-narrow" id="token-actions-dialog" aria-labelledby="token-actions-title">
      <div class="dialog-head">
        <div class="issuer-text">
          <div class="mono-micro">${escapeHtml(token.tag.toUpperCase())}</div>
          <h2 id="token-actions-title" class="dialog-title">${escapeHtml(token.issuer)}</h2>
          <p class="account-name">${escapeHtml(token.account)}</p>
        </div>
        <button type="button" class="icon-btn" data-close-dialog aria-label="${t(loc, "close")}">${icons.close(16)}</button>
      </div>
      <div class="dialog-body action-sheet-body">
        <div class="action-sheet-list">
          <button type="button" class="action-sheet-item ${token.pinned ? "is-active" : ""}" data-sheet-action="pin">
            ${icons.pin(16)}
            <span>${token.pinned ? t(loc, "unpinTitle") : t(loc, "pinTitle")}</span>
          </button>
          <button type="button" class="action-sheet-item" data-sheet-action="qr">
            ${icons.qr(16)}
            <span>${t(loc, "qrTitle")}</span>
          </button>
          <button type="button" class="action-sheet-item" data-sheet-action="edit">
            ${icons.edit(16)}
            <span>${t(loc, "editTitle")}</span>
          </button>
          <button type="button" class="action-sheet-item is-danger" data-sheet-action="delete">
            ${icons.trash(16)}
            <span>${t(loc, "deleteTitle")}</span>
          </button>
        </div>
      </div>
    </dialog>
  `;
}

export interface ConfirmDialogOptions {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  danger?: boolean;
}

export function renderConfirmModal(opts: ConfirmDialogOptions, loc: Locale): string {
  return `
    <dialog class="hw-dialog is-narrow" data-sub-dialog aria-labelledby="confirm-dialog-title">
      <div class="dialog-head">
        <h2 id="confirm-dialog-title" class="dialog-title">${escapeHtml(opts.title)}</h2>
        <button type="button" class="icon-btn" data-sub-cancel aria-label="${t(loc, "close")}">${icons.close(16)}</button>
      </div>
      <div class="dialog-body stack-form">
        <p class="confirm-message">${escapeHtml(opts.message)}</p>
        <div class="dialog-foot">
          <button type="button" class="hw-btn" data-sub-cancel>${escapeHtml(opts.cancelLabel)}</button>
          <button type="button" class="hw-btn ${opts.danger ? "is-danger" : "is-primary"}" data-sub-confirm>${escapeHtml(opts.confirmLabel)}</button>
        </div>
      </div>
    </dialog>
  `;
}

export interface ChoiceDialogOption<T extends string> {
  value: T;
  label: string;
  tone?: "primary" | "danger" | "default";
}

export interface ChoiceDialogOptions<T extends string> {
  title: string;
  message: string;
  cancelLabel: string;
  choices: ChoiceDialogOption<T>[];
}

export function renderChoiceModal<T extends string>(
  opts: ChoiceDialogOptions<T>,
  loc: Locale,
): string {
  const buttons = opts.choices
    .map((c) => {
      const toneCls =
        c.tone === "primary" ? "is-primary" : c.tone === "danger" ? "is-danger" : "";
      return `<button type="button" class="hw-btn ${toneCls}" data-sub-choice="${escapeHtml(c.value)}">${escapeHtml(c.label)}</button>`;
    })
    .join("");
  return `
    <dialog class="hw-dialog is-narrow" data-sub-dialog aria-labelledby="choice-dialog-title">
      <div class="dialog-head">
        <h2 id="choice-dialog-title" class="dialog-title">${escapeHtml(opts.title)}</h2>
        <button type="button" class="icon-btn" data-sub-cancel aria-label="${t(loc, "close")}">${icons.close(16)}</button>
      </div>
      <div class="dialog-body stack-form">
        <p class="confirm-message">${escapeHtml(opts.message)}</p>
        <div class="dialog-foot">
          <button type="button" class="hw-btn" data-sub-cancel>${escapeHtml(opts.cancelLabel)}</button>
          ${buttons}
        </div>
      </div>
    </dialog>
  `;
}

export interface PasswordPromptOptions {
  title: string;
  message: string;
  submitLabel: string;
  minLength?: number;
}

export function renderPasswordPromptModal(opts: PasswordPromptOptions, loc: Locale): string {
  const minAttr = opts.minLength ? `minlength="${opts.minLength}"` : "";
  return `
    <dialog class="hw-dialog is-narrow" data-sub-dialog aria-labelledby="pw-prompt-title">
      <div class="dialog-head">
        <h2 id="pw-prompt-title" class="dialog-title">${escapeHtml(opts.title)}</h2>
        <button type="button" class="icon-btn" data-sub-cancel aria-label="${t(loc, "close")}">${icons.close(16)}</button>
      </div>
      <form class="dialog-body stack-form" data-form="pw-prompt">
        <p class="confirm-message">${escapeHtml(opts.message)}</p>
        <div class="password-wrap">
          <input
            type="password"
            name="promptPassword"
            class="hw-input"
            placeholder="${t(loc, "passwordPlaceholder")}"
            ${minAttr}
            required
            autocomplete="off"
            data-autofocus
          />
          <button type="button" class="icon-btn" data-action="toggle-pw-visibility" aria-label="${t(loc, "toggleUri")}">${icons.eye(15)}</button>
        </div>
        <div class="dialog-foot">
          <button type="button" class="hw-btn" data-sub-cancel>${t(loc, "cancel")}</button>
          <button type="submit" class="hw-btn is-primary">${escapeHtml(opts.submitLabel)}</button>
        </div>
      </form>
    </dialog>
  `;
}
