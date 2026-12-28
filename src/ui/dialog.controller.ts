import { decodeBase32 } from "../core/base32";
import { buildOtpAuthUri, parseImportText } from "../core/otpauth";
import { evaluatePasswordStrength } from "../core/password";
import { inferTag, normalizeIssuer } from "../core/tags";
import {
  type CameraScannerHandle,
  decodeQrFromImageFile,
  renderQrSvg,
  startCameraQrScanner,
} from "../core/qr";
import { formatTotpCode, generateTotp } from "../core/totp";
import type { TotpAlgorithm, TotpDigits, TotpToken } from "../core/types";
import { isEncryptedVaultEnvelope } from "../core/vault.crypto";
import { t } from "../i18n";
import type { TaktStore } from "../state/store";
import { copyToClipboard, downloadTextFile } from "../utils/browser";
import {
  type ChoiceDialogOptions,
  type ConfirmDialogOptions,
  type PasswordPromptOptions,
  renderAddEditModal,
  renderChoiceModal,
  renderConfirmModal,
  renderPasswordPromptModal,
  renderQrExportModal,
  renderTokenActionsModal,
  renderVaultModal,
} from "./modals.view";

export class DialogController {
  private activeCamera: CameraScannerHandle | null = null;

  constructor(
    private readonly container: HTMLElement,
    private readonly store: TaktStore,
  ) {}

  hasOpenDialog(): boolean {
    return Boolean(this.container.querySelector("dialog[open]"));
  }

  close(): void {
    this.stopCamera();
    const dialogs = this.container.querySelectorAll<HTMLDialogElement>("dialog[open]");
    dialogs.forEach((d) => d.close());
    this.container.innerHTML = "";
  }

  openTokenActions(tokenId: string): void {
    const token = this.store.getState().tokens.find((item) => item.id === tokenId);
    if (!token) return;
    const loc = this.store.locale();
    const dialog = this.mount(renderTokenActionsModal(token, loc));

    dialog.querySelectorAll<HTMLButtonElement>("[data-sheet-action]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const act = btn.dataset.sheetAction;
        if (act === "pin") {
          this.close();
          await this.store.togglePin(token.id);
        } else if (act === "qr") {
          await this.openQrExport(token.id);
        } else if (act === "edit") {
          this.openAddEdit(token);
        } else if (act === "delete") {
          const ok = await this.confirm({
            title: t(loc, "deleteTitle"),
            message: t(loc, "deleteConfirm", { issuer: token.issuer, account: token.account }),
            confirmLabel: t(loc, "deleteTitle"),
            cancelLabel: t(loc, "cancel"),
            danger: true,
          });
          if (ok) {
            this.close();
            await this.store.deleteToken(token.id);
          }
        }
      });
    });
  }

  confirm(opts: ConfirmDialogOptions): Promise<boolean> {
    const loc = this.store.locale();
    return new Promise((resolve) => {
      const host = document.createElement("div");
      host.innerHTML = renderConfirmModal(opts, loc);
      const sub = host.firstElementChild as HTMLDialogElement | null;
      if (!sub) return resolve(false);
      this.container.appendChild(sub);

      let settled = false;
      const finish = (val: boolean) => {
        if (settled) return;
        settled = true;
        if (sub.open) sub.close();
        sub.remove();
        resolve(val);
      };

      sub.addEventListener("cancel", (ev) => {
        ev.preventDefault();
        finish(false);
      });
      sub.addEventListener("click", (ev) => {
        if (ev.target === sub) finish(false);
      });
      sub.querySelectorAll("[data-sub-cancel]").forEach((el) =>
        el.addEventListener("click", () => finish(false)),
      );
      sub.querySelector("[data-sub-confirm]")?.addEventListener("click", () => finish(true));

      sub.setAttribute("tabindex", "-1");
      sub.showModal();
      sub.focus({ preventScroll: true });
    });
  }

  choose<T extends string>(opts: ChoiceDialogOptions<T>): Promise<T | null> {
    const loc = this.store.locale();
    return new Promise((resolve) => {
      const host = document.createElement("div");
      host.innerHTML = renderChoiceModal(opts, loc);
      const sub = host.firstElementChild as HTMLDialogElement | null;
      if (!sub) return resolve(null);
      this.container.appendChild(sub);

      let settled = false;
      const finish = (val: T | null) => {
        if (settled) return;
        settled = true;
        if (sub.open) sub.close();
        sub.remove();
        resolve(val);
      };

      sub.addEventListener("cancel", (ev) => {
        ev.preventDefault();
        finish(null);
      });
      sub.addEventListener("click", (ev) => {
        if (ev.target === sub) finish(null);
      });
      sub.querySelectorAll("[data-sub-cancel]").forEach((el) =>
        el.addEventListener("click", () => finish(null)),
      );
      sub.querySelectorAll<HTMLButtonElement>("[data-sub-choice]").forEach((btn) =>
        btn.addEventListener("click", () => finish((btn.dataset.subChoice as T) ?? null)),
      );

      sub.setAttribute("tabindex", "-1");
      sub.showModal();
      sub.focus({ preventScroll: true });
    });
  }

  promptPassword(opts: PasswordPromptOptions): Promise<string | null> {
    const loc = this.store.locale();
    return new Promise((resolve) => {
      const host = document.createElement("div");
      host.innerHTML = renderPasswordPromptModal(opts, loc);
      const sub = host.firstElementChild as HTMLDialogElement | null;
      if (!sub) return resolve(null);
      this.container.appendChild(sub);

      let settled = false;
      const finish = (val: string | null) => {
        if (settled) return;
        settled = true;
        if (sub.open) sub.close();
        sub.remove();
        resolve(val);
      };

      sub.addEventListener("cancel", (ev) => {
        ev.preventDefault();
        finish(null);
      });
      sub.addEventListener("click", (ev) => {
        if (ev.target === sub) finish(null);
      });
      sub.querySelectorAll("[data-sub-cancel]").forEach((el) =>
        el.addEventListener("click", () => finish(null)),
      );
      sub.querySelector<HTMLFormElement>('[data-form="pw-prompt"]')?.addEventListener("submit", (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.currentTarget as HTMLFormElement);
        const val = String(fd.get("promptPassword") ?? "");
        if (!val) return;
        finish(val);
      });

      sub.setAttribute("tabindex", "-1");
      sub.showModal();
      const input = sub.querySelector<HTMLInputElement>("[data-autofocus]");
      if (input) input.focus({ preventScroll: true });
      else sub.focus({ preventScroll: true });
    });
  }

  openAddEdit(editToken: TotpToken | null = null): void {
    const loc = this.store.locale();
    const dialog = this.mount(renderAddEditModal(editToken, this.store.getAllTags(), loc));
    this.wireAddEdit(dialog);
  }

  async openQrExport(tokenId: string): Promise<void> {
    const token = this.store.getState().tokens.find((item) => item.id === tokenId);
    if (!token) return;
    const loc = this.store.locale();
    const svg = await renderQrSvg(buildOtpAuthUri(token));
    const dialog = this.mount(renderQrExportModal(token, svg, loc));

    dialog.querySelector('[data-action="toggle-export-uri"]')?.addEventListener("click", () => {
      const inp = dialog.querySelector<HTMLInputElement>("[data-export-uri-input]");
      if (inp) inp.type = inp.type === "password" ? "text" : "password";
    });

    dialog
      .querySelector<HTMLButtonElement>('[data-action="copy-export-uri"]')
      ?.addEventListener("click", async (ev) => {
        const raw = (ev.currentTarget as HTMLButtonElement).dataset.uri ?? "";
        if (!raw) return;
        await copyToClipboard(raw);
        this.store.showToast(t(this.store.locale(), "uriCopied"), "success");
      });
  }

  openVaultSettings(): void {
    const dialog = this.mount(renderVaultModal(this.store.getState()));
    this.wireVault(dialog);
  }

  private stopCamera(): void {
    if (this.activeCamera) {
      this.activeCamera.stop();
      this.activeCamera = null;
    }
  }

  private mount(markup: string): HTMLDialogElement {
    this.close();
    this.container.innerHTML = markup;
    const dialog = this.container.querySelector<HTMLDialogElement>("dialog");
    if (!dialog) throw new Error("Dialog element missing");
    dialog.addEventListener("close", () => this.stopCamera());
    dialog.addEventListener("click", (ev) => {
      if (ev.target === dialog) this.close();
    });
    dialog.setAttribute("tabindex", "-1");
    dialog.showModal();
    const auto = dialog.querySelector<HTMLElement>("[data-autofocus]");
    if (auto) auto.focus({ preventScroll: true });
    else dialog.focus({ preventScroll: true });
    return dialog;
  }

  private wireAddEdit(dialog: HTMLDialogElement): void {
    const loc = this.store.locale();
    const tabs = dialog.querySelectorAll<HTMLButtonElement>("[data-modal-tab]");
    const panes = dialog.querySelectorAll<HTMLElement>("[data-tab-pane]");

    for (const tab of tabs) {
      tab.addEventListener("click", () => {
        const target = tab.dataset.modalTab;
        if (target !== "qr") this.resetCameraUi(dialog);
        tabs.forEach((b) => b.classList.toggle("is-active", b === tab));
        panes.forEach((p) => p.classList.toggle("is-active", p.dataset.tabPane === target));
      });
    }

    const manualForm = dialog.querySelector<HTMLFormElement>('[data-form="save-token"]');
    const previewDigits = dialog.querySelector<HTMLElement>("[data-preview-digits]");
    const updatePreview = async () => {
      if (!manualForm || !previewDigits) return;
      const fd = new FormData(manualForm);
      const secret = String(fd.get("secret") ?? "").trim();
      const algorithm = (String(fd.get("algorithm") ?? "SHA-1") as TotpAlgorithm) || "SHA-1";
      const digits = (Number(fd.get("digits") ?? 6) === 8 ? 8 : 6) as TotpDigits;
      const period = Math.min(300, Math.max(5, Number(fd.get("period") ?? 30) || 30));
      if (!secret) {
        previewDigits.textContent = "--- ---";
        return;
      }
      try {
        const code = await generateTotp({ secret, algorithm, digits, period });
        previewDigits.textContent = formatTotpCode(code);
      } catch {
        previewDigits.textContent = t(loc, "invalidSecret");
      }
    };
    manualForm?.addEventListener("input", () => void updatePreview());
    manualForm?.addEventListener("change", () => void updatePreview());
    void updatePreview();

    manualForm?.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const errEl = dialog.querySelector<HTMLElement>("[data-manual-error]");
      const fd = new FormData(manualForm);
      const id = String(fd.get("id") ?? "").trim();
      const issuer = String(fd.get("issuer") ?? "").trim();
      const account = String(fd.get("account") ?? "").trim() || "default";
      const secret = String(fd.get("secret") ?? "").trim();
      const tag = String(fd.get("tag") ?? "").trim() || "General";
      const algorithm = (String(fd.get("algorithm") ?? "SHA-1") as TotpAlgorithm) || "SHA-1";
      const digits = (Number(fd.get("digits") ?? 6) === 8 ? 8 : 6) as TotpDigits;
      const period = Number(fd.get("period") ?? 30);

      try {
        decodeBase32(secret);
        if (!Number.isFinite(period) || period < 5 || period > 300) {
          throw new Error(t(loc, "errPeriodRange"));
        }
        if (id) {
          await this.store.updateToken(id, { issuer, account, secret, tag, algorithm, digits, period });
        } else {
          await this.store.addTokens([{ issuer, account, secret, tag, algorithm, digits, period }]);
        }
        this.close();
      } catch (err) {
        if (errEl) {
          errEl.textContent = err instanceof Error ? err.message : "Error";
          errEl.hidden = false;
        }
      }
    });

    const uriForm = dialog.querySelector<HTMLFormElement>('[data-form="import-uri"]');
    uriForm?.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const errEl = dialog.querySelector<HTMLElement>("[data-uri-error]");
      const fd = new FormData(uriForm);
      const text = String(fd.get("uriText") ?? "");
      const customTag = String(fd.get("tag") ?? "").trim();
      try {
        const drafts = parseImportText(text).map((d) => {
          const issuer = normalizeIssuer(d.issuer);
          return { ...d, issuer, tag: customTag || inferTag(issuer) };
        });
        await this.store.addTokens(drafts);
        this.close();
      } catch (err) {
        if (errEl) {
          errEl.textContent = err instanceof Error ? err.message : "Error";
          errEl.hidden = false;
        }
      }
    });

    this.wireQrTab(dialog);
  }

  private resetCameraUi(dialog: HTMLDialogElement): void {
    this.stopCamera();
    const stage = dialog.querySelector<HTMLElement>("[data-camera-stage]");
    const lbl = dialog.querySelector<HTMLElement>("[data-camera-btn-label]");
    if (stage) stage.hidden = true;
    if (lbl) lbl.textContent = t(this.store.locale(), "qrCamStart");
  }

  private wireQrTab(dialog: HTMLDialogElement): void {
    const loc = this.store.locale();
    const qrError = dialog.querySelector<HTMLElement>("[data-qr-error]");
    const showQrErr = (msg: string) => {
      if (qrError) {
        qrError.textContent = msg;
        qrError.hidden = false;
      }
    };

    const handleDecoded = async (raw: string) => {
      try {
        const drafts = parseImportText(raw).map((d) => {
          const issuer = normalizeIssuer(d.issuer);
          return { ...d, issuer, tag: inferTag(issuer) };
        });
        await this.store.addTokens(drafts);
        this.close();
      } catch (err) {
        showQrErr(err instanceof Error ? err.message : t(loc, "errInvalidQr"));
      }
    };

    const processFile = async (file: File) => {
      if (qrError) qrError.hidden = true;
      try {
        await handleDecoded(await decodeQrFromImageFile(file));
      } catch (err) {
        showQrErr(err instanceof Error ? err.message : t(loc, "errInvalidQr"));
      }
    };

    const fileInput = dialog.querySelector<HTMLInputElement>("[data-qr-file-input]");
    fileInput?.addEventListener("change", async () => {
      const file = fileInput.files?.[0];
      if (file) await processFile(file);
      fileInput.value = "";
    });

    const dropzone = dialog.querySelector<HTMLElement>("[data-qr-dropzone]");
    dropzone?.addEventListener("dragover", (ev) => {
      ev.preventDefault();
      dropzone.classList.add("is-dragover");
    });
    dropzone?.addEventListener("dragleave", () => dropzone.classList.remove("is-dragover"));
    dropzone?.addEventListener("drop", async (ev) => {
      ev.preventDefault();
      dropzone.classList.remove("is-dragover");
      const file = ev.dataTransfer?.files?.[0];
      if (file) await processFile(file);
    });

    dialog
      .querySelector<HTMLButtonElement>('[data-action="toggle-camera-scan"]')
      ?.addEventListener("click", async () => {
        if (this.activeCamera) {
          this.resetCameraUi(dialog);
          return;
        }
        const stage = dialog.querySelector<HTMLElement>("[data-camera-stage]");
        const video = dialog.querySelector<HTMLVideoElement>("[data-camera-video]");
        const lbl = dialog.querySelector<HTMLElement>("[data-camera-btn-label]");
        if (!video || !stage) return;
        if (qrError) qrError.hidden = true;
        try {
          stage.hidden = false;
          if (lbl) lbl.textContent = t(loc, "qrCamStop");
          this.activeCamera = await startCameraQrScanner(
            video,
            (code) => void handleDecoded(code),
            (msg) => {
              this.resetCameraUi(dialog);
              showQrErr(msg);
            },
          );
        } catch (err) {
          this.resetCameraUi(dialog);
          showQrErr(err instanceof Error ? err.message : "Camera unavailable");
        }
      });
  }

  private wireVault(dialog: HTMLDialogElement): void {
    const loc = this.store.locale();
    const errEl = dialog.querySelector<HTMLElement>("[data-vault-error]");
    const syncErrEl = dialog.querySelector<HTMLElement>("[data-sync-error]");
    const showErr = (msg: string) => {
      if (errEl) {
        errEl.textContent = msg;
        errEl.hidden = false;
      }
    };
    const showSyncErr = (msg: string) => {
      if (syncErrEl) {
        syncErrEl.textContent = msg;
        syncErrEl.hidden = false;
      }
    };

    dialog
      .querySelector<HTMLFormElement>('[data-form="enable-sync"]')
      ?.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const form = ev.currentTarget as HTMLFormElement;
        const fd = new FormData(form);
        const btn = form.querySelector<HTMLButtonElement>("[data-sync-submit]");
        if (btn) {
          btn.disabled = true;
          btn.textContent = t(loc, "syncStatusSyncing");
        }
        try {
          await this.store.enableSync(String(fd.get("syncToken") ?? ""));
          this.openVaultSettings();
        } catch (err) {
          if (btn) {
            btn.disabled = false;
            btn.textContent = t(loc, "syncEnableBtn");
          }
          showSyncErr(err instanceof Error ? err.message : "Error");
        }
      });

    dialog
      .querySelector<HTMLButtonElement>('[data-action="pull-initial-sync"]')
      ?.addEventListener("click", async () => {
        const input = dialog.querySelector<HTMLInputElement>('input[name="syncToken"]');
        const syncToken = (input?.value ?? "").trim();
        const st = this.store.getState();
        if (st.vaultMode === "plain" && st.tokens.length > 0) {
          const ok = await this.confirm({
            title: t(loc, "syncPullInitBtn"),
            message: t(loc, "pullPlainConfirm", { n: st.tokens.length }),
            confirmLabel: t(loc, "confirmBtn"),
            cancelLabel: t(loc, "cancel"),
            danger: true,
          });
          if (!ok) return;
        }
        const pw = await this.promptPassword({
          title: t(loc, "syncPullInitBtn"),
          message: t(loc, "pullMasterPwPrompt"),
          submitLabel: t(loc, "confirmBtn"),
          minLength: 4,
        });
        if (!pw) return;
        try {
          await this.store.pullInitialRemoteVault(syncToken, pw);
          this.close();
        } catch (err) {
          showSyncErr(err instanceof Error ? err.message : "Error");
        }
      });

    dialog
      .querySelector<HTMLButtonElement>('[data-action="sync-now"]')
      ?.addEventListener("click", async (ev) => {
        const btn = ev.currentTarget as HTMLButtonElement;
        btn.disabled = true;
        btn.textContent = t(loc, "syncStatusSyncing");
        await this.store.syncNow();
        this.openVaultSettings();
      });

    dialog
      .querySelector<HTMLButtonElement>('[data-action="disable-sync"]')
      ?.addEventListener("click", () => {
        this.store.disableSync();
        this.openVaultSettings();
      });

    dialog
      .querySelector<HTMLButtonElement>('[data-action="sync-use-remote"]')
      ?.addEventListener("click", async () => {
        const pw = await this.promptPassword({
          title: t(loc, "syncUseRemoteBtn"),
          message: t(loc, "pullMasterPwPrompt"),
          submitLabel: t(loc, "confirmBtn"),
          minLength: 4,
        });
        if (!pw) return;
        try {
          await this.store.resolveConflictUseRemote(pw);
          this.openVaultSettings();
        } catch (err) {
          showSyncErr(err instanceof Error ? err.message : "Error");
        }
      });

    dialog
      .querySelector<HTMLButtonElement>('[data-action="sync-force-local"]')
      ?.addEventListener("click", async (ev) => {
        const btn = ev.currentTarget as HTMLButtonElement;
        btn.disabled = true;
        btn.textContent = t(loc, "syncStatusSyncing");
        await this.store.resolveConflictPushLocal();
        this.openVaultSettings();
      });

    const wirePwFeedback = (
      form: HTMLFormElement | null,
      pwField: string,
      confirmField: string,
      currentField?: string,
    ) => {
      if (!form) return;
      const pwInput = form.querySelector<HTMLInputElement>(`input[name="${pwField}"]`);
      const confirmInput = form.querySelector<HTMLInputElement>(`input[name="${confirmField}"]`);
      const currentInput = currentField
        ? form.querySelector<HTMLInputElement>(`input[name="${currentField}"]`)
        : null;
      const meter = form.querySelector<HTMLElement>("[data-pw-meter]");
      const strengthLbl = form.querySelector<HTMLElement>("[data-pw-strength-label]");
      const matchEl = form.querySelector<HTMLElement>("[data-pw-match-status]");
      const submitBtn = form.querySelector<HTMLButtonElement>("[data-pw-submit]");

      const refresh = () => {
        const pw = pwInput?.value ?? "";
        const cf = confirmInput?.value ?? "";
        const curOk = currentInput ? currentInput.value.length > 0 : true;
        const strength = evaluatePasswordStrength(pw);

        if (meter) meter.dataset.level = String(strength.level);
        if (strengthLbl) strengthLbl.textContent = t(loc, strength.labelKey);

        let canSubmit = false;
        if (matchEl) {
          matchEl.classList.remove("is-ok", "is-diff");
          if (pw.length > 0 && pw.length < 4) {
            matchEl.textContent = t(loc, "pwTooShort");
            matchEl.classList.add("is-diff");
          } else if (cf.length === 0) {
            matchEl.textContent = "";
          } else if (pw === cf) {
            matchEl.textContent = `✓ ${t(loc, "pwMatchOk")}`;
            matchEl.classList.add("is-ok");
            canSubmit = pw.length >= 4 && curOk;
          } else {
            matchEl.textContent = `✕ ${t(loc, "pwMatchDiff")}`;
            matchEl.classList.add("is-diff");
          }
        }
        if (submitBtn) submitBtn.disabled = !canSubmit;
      };

      form.addEventListener("input", refresh);
      refresh();
    };

    const enableForm = dialog.querySelector<HTMLFormElement>('[data-form="enable-encryption"]');
    wirePwFeedback(enableForm, "password", "confirm");
    enableForm?.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.currentTarget as HTMLFormElement);
      const pw = String(fd.get("password") ?? "");
      if (pw !== String(fd.get("confirm") ?? "")) return showErr(t(loc, "pwMismatch"));
      try {
        await this.store.enableEncryption(pw);
        this.openVaultSettings();
      } catch (err) {
        showErr(err instanceof Error ? err.message : "Error");
      }
    });

    const changeForm = dialog.querySelector<HTMLFormElement>('[data-form="change-password"]');
    wirePwFeedback(changeForm, "next", "confirm", "current");
    changeForm?.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.currentTarget as HTMLFormElement);
      const next = String(fd.get("next") ?? "");
      if (next !== String(fd.get("confirm") ?? "")) return showErr(t(loc, "pwMismatch"));
      try {
        await this.store.changeMasterPassword(String(fd.get("current") ?? ""), next);
        this.close();
      } catch (err) {
        showErr(err instanceof Error ? err.message : "Error");
      }
    });

    dialog.querySelectorAll<HTMLButtonElement>("[data-pref-theme]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = btn.dataset.prefTheme === "dark" ? "dark" : "light";
        if (this.store.getState().preferences.theme === next) return;
        this.store.setTheme(next);
        this.openVaultSettings();
      });
    });

    dialog.querySelectorAll<HTMLButtonElement>("[data-pref-locale]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = btn.dataset.prefLocale === "en" ? "en" : "zh";
        if (this.store.locale() === next) return;
        this.store.updatePreferences({ locale: next });
        this.openVaultSettings();
      });
    });

    dialog
      .querySelector<HTMLButtonElement>('[data-action="disable-encryption"]')
      ?.addEventListener("click", async () => {
        const current = await this.promptPassword({
          title: t(loc, "pwDisableBtn"),
          message: t(loc, "pwDisablePrompt"),
          submitLabel: t(loc, "pwDisableBtn"),
        });
        if (!current) return;
        try {
          await this.store.disableEncryption(current);
          this.close();
        } catch (err) {
          showErr(err instanceof Error ? err.message : "Error");
        }
      });

    dialog.querySelector<HTMLSelectElement>("[data-pref-autolock]")?.addEventListener("change", (ev) => {
      const val = Number((ev.currentTarget as HTMLSelectElement).value);
      const mins = Number.isFinite(val) ? val : 5;
      this.store.updatePreferences({ autoLockMinutes: mins });
      this.store.showToast(
        mins === 0
          ? t(loc, "toastAutoLockOff")
          : mins < 1
            ? t(loc, "toastAutoLockSec", { n: Math.round(mins * 60) })
            : t(loc, "toastAutoLockSet", { n: mins }),
        "neutral",
      );
    });

    dialog.querySelector<HTMLInputElement>("[data-pref-nextcode]")?.addEventListener("change", (ev) => {
      this.store.updatePreferences({ showNextCode: (ev.currentTarget as HTMLInputElement).checked });
    });

    dialog
      .querySelector<HTMLButtonElement>('[data-action="export-encrypted"]')
      ?.addEventListener("click", async () => {
        try {
          let backupPw: string | undefined;
          if (this.store.getState().vaultMode !== "encrypted") {
            const pw = await this.promptPassword({
              title: t(loc, "backupExportEnc"),
              message: t(loc, "backupPwPrompt"),
              submitLabel: t(loc, "confirmBtn"),
              minLength: 4,
            });
            if (!pw) return;
            backupPw = pw;
          }
          const envelope = await this.store.exportEncryptedBackup(backupPw);
          const stamp = new Date().toISOString().slice(0, 10);
          downloadTextFile(`takt-${stamp}.takt.json`, JSON.stringify(envelope, null, 2));
          this.store.showToast(t(loc, "toastBackupExported"), "success");
        } catch (err) {
          this.store.showToast(err instanceof Error ? err.message : "Error", "error");
        }
      });

    dialog
      .querySelector<HTMLButtonElement>('[data-action="export-uris"]')
      ?.addEventListener("click", async () => {
        const tokens = this.store.getState().tokens;
        if (tokens.length === 0) return this.store.showToast(t(loc, "toastBackupEmpty"), "warn");
        const ok = await this.confirm({
          title: t(loc, "backupExportUri"),
          message: t(loc, "backupUriConfirm"),
          confirmLabel: t(loc, "confirmBtn"),
          cancelLabel: t(loc, "cancel"),
          danger: true,
        });
        if (!ok) return;
        const stamp = new Date().toISOString().slice(0, 10);
        downloadTextFile(
          `takt-uris-${stamp}.txt`,
          `${tokens.map((item) => buildOtpAuthUri(item)).join("\n")}\n`,
          "text/plain;charset=utf-8",
        );
        this.store.showToast(t(loc, "toastUriExported", { n: tokens.length }), "warn");
      });

    dialog
      .querySelector<HTMLInputElement>("[data-backup-file-input]")
      ?.addEventListener("change", async (ev) => {
        const input = ev.currentTarget as HTMLInputElement;
        const file = input.files?.[0];
        if (!file) return;
        try {
          const text = await file.text();
          let parsedJson: unknown = null;
          try {
            parsedJson = JSON.parse(text);
          } catch {
            parsedJson = null;
          }
          if (isEncryptedVaultEnvelope(parsedJson)) {
            const pw = await this.promptPassword({
              title: t(loc, "backupImport"),
              message: t(loc, "backupDecryptPrompt"),
              submitLabel: t(loc, "confirmBtn"),
            });
            if (!pw) return;
            const mode = await this.choose<"merge" | "replace">({
              title: t(loc, "importModeTitle"),
              message: t(loc, "backupReplaceConfirm"),
              cancelLabel: t(loc, "cancel"),
              choices: [
                { value: "merge", label: t(loc, "importMergeBtn"), tone: "primary" },
                { value: "replace", label: t(loc, "importReplaceBtn"), tone: "danger" },
              ],
            });
            if (!mode) return;
            await this.store.importEncryptedBackup(parsedJson, pw, mode);
          } else {
            const drafts = parseImportText(text).map((d) => {
              const issuer = normalizeIssuer(d.issuer);
              return { ...d, issuer, tag: inferTag(issuer) };
            });
            await this.store.addTokens(drafts);
          }
          this.close();
        } catch (err) {
          this.store.showToast(err instanceof Error ? err.message : "Error", "error");
        } finally {
          input.value = "";
        }
      });

    dialog
      .querySelector<HTMLButtonElement>('[data-action="reset-vault"]')
      ?.addEventListener("click", async () => {
        const st = this.store.getState();
        if (st.sync.available && st.sync.enabled) {
          const choice = await this.choose<"local" | "both">({
            title: t(loc, "dangerTitle"),
            message: t(loc, "dangerSyncConfirm"),
            cancelLabel: t(loc, "cancel"),
            choices: [
              { value: "local", label: t(loc, "dangerLocalOnlyBtn") },
              { value: "both", label: t(loc, "dangerWithServerBtn"), tone: "danger" },
            ],
          });
          if (!choice) return;
          try {
            await this.store.resetVault(choice === "both");
            this.close();
          } catch (err) {
            showSyncErr(err instanceof Error ? err.message : "Error");
          }
          return;
        }
        const ok = await this.confirm({
          title: t(loc, "dangerTitle"),
          message: t(loc, "dangerConfirm"),
          confirmLabel: t(loc, "dangerBtn"),
          cancelLabel: t(loc, "cancel"),
          danger: true,
        });
        if (ok) {
          await this.store.resetVault(false);
          this.close();
        }
      });
  }
}
