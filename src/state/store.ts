import { normalizeBase32 } from "../core/base32";
import type { ParsedTokenDraft } from "../core/otpauth";
import {
  clearStoredVault,
  createDemoTokens,
  createTokenId,
  loadPreferences,
  loadStoredVault,
  saveEncryptedVault,
  savePlainVault,
  savePreferences,
} from "../core/storage";
import {
  checkServerHealth,
  clearSyncConfig,
  loadSyncConfig,
  pullRemoteVault,
  pushRemoteVault,
  type RemoteVaultRecord,
  saveSyncConfig,
  type SyncConfig,
} from "../core/sync";
import type {
  AppPreferences,
  EncryptedVaultEnvelope,
  FilterState,
  Locale,
  ThemeMode,
  TotpToken,
  VaultMode,
  VaultPayload,
} from "../core/types";
import {
  decryptVault,
  type DerivedVaultKey,
  encryptVault,
  encryptVaultWithKey,
} from "../core/vault-crypto";
import { t } from "../i18n";

export type ToastTone = "neutral" | "success" | "warn" | "error";
export type SyncStatus = "idle" | "syncing" | "synced" | "conflict" | "error";

export interface ToastMessage {
  id: number;
  text: string;
  tone: ToastTone;
}

export interface SyncState {
  available: boolean;
  serverHasVault: boolean;
  enabled: boolean;
  version: number;
  remoteVersion: number;
  status: SyncStatus;
  lastSyncedAt: number | null;
}

export interface AppState {
  tokens: TotpToken[];
  vaultMode: VaultMode;
  locked: boolean;
  preferences: AppPreferences;
  filter: FilterState;
  copiedTokenId: string | null;
  toast: ToastMessage | null;
  sync: SyncState;
}

type Listener = (state: AppState) => void;

export class TaktStore {
  private state: AppState;
  private listeners = new Set<Listener>();
  private derivedKey: DerivedVaultKey | null = null;
  private encryptedEnvelope: EncryptedVaultEnvelope | null = null;
  private syncConfig: SyncConfig;
  private conflictRecord: RemoteVaultRecord | null = null;
  private toastSeq = 0;
  private toastTimer: number | null = null;
  private copiedTimer: number | null = null;
  private idleTimer: number | null = null;

  constructor() {
    const prefs = loadPreferences();
    const stored = loadStoredVault();
    this.syncConfig = loadSyncConfig();

    const sync: SyncState = {
      available: false,
      serverHasVault: false,
      enabled: this.syncConfig.enabled,
      version: this.syncConfig.version,
      remoteVersion: 0,
      status: this.syncConfig.enabled ? "synced" : "idle",
      lastSyncedAt: this.syncConfig.lastSyncedAt,
    };

    this.state =
      stored.mode === "encrypted"
        ? {
            tokens: [],
            vaultMode: "encrypted",
            locked: true,
            preferences: prefs,
            filter: { query: "", tag: "ALL" },
            copiedTokenId: null,
            toast: null,
            sync,
          }
        : {
            tokens: stored.tokens,
            vaultMode: "plain",
            locked: false,
            preferences: prefs,
            filter: { query: "", tag: "ALL" },
            copiedTokenId: null,
            toast: null,
            sync,
          };

    if (stored.mode === "encrypted") {
      this.encryptedEnvelope = stored.envelope;
    }

    this.applyDomPreferences(prefs);
  }

  getState(): AppState {
    return this.state;
  }

  locale(): Locale {
    return this.state.preferences.locale;
  }

  getEncryptedEnvelope(): EncryptedVaultEnvelope | null {
    return this.encryptedEnvelope;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private setState(patch: Partial<AppState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private setSyncState(patch: Partial<SyncState>): void {
    this.setState({ sync: { ...this.state.sync, ...patch } });
  }

  private applyDomPreferences(prefs: AppPreferences): void {
    if (typeof document === "undefined") return;
    document.documentElement.dataset.theme = prefs.theme;
    document.documentElement.lang = prefs.locale === "zh" ? "zh-CN" : "en";
  }

  showToast(text: string, tone: ToastTone = "neutral"): void {
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    const id = ++this.toastSeq;
    this.setState({ toast: { id, text, tone } });
    this.toastTimer = window.setTimeout(() => {
      if (this.state.toast?.id === id) this.setState({ toast: null });
    }, 2400);
  }

  markCopied(tokenId: string, label: string): void {
    if (this.copiedTimer !== null) window.clearTimeout(this.copiedTimer);
    this.setState({ copiedTokenId: tokenId });
    this.showToast(t(this.locale(), "toastCopied", { name: label }), "success");
    this.copiedTimer = window.setTimeout(() => {
      if (this.state.copiedTokenId === tokenId) this.setState({ copiedTokenId: null });
    }, 1500);
  }

  touchActivity(): void {
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    const minutes = this.state.preferences.autoLockMinutes;
    if (this.state.vaultMode === "encrypted" && !this.state.locked && minutes > 0) {
      this.idleTimer = window.setTimeout(() => {
        this.lockVault(t(this.locale(), "toastAutoLocked"));
      }, minutes * 60 * 1000);
    }
  }

  setTheme(theme: ThemeMode): void {
    this.updatePreferences({ theme });
  }

  toggleTheme(): void {
    this.setTheme(this.state.preferences.theme === "light" ? "dark" : "light");
  }

  toggleLocale(): void {
    this.updatePreferences({ locale: this.locale() === "zh" ? "en" : "zh" });
  }

  updatePreferences(patch: Partial<AppPreferences>): void {
    const preferences = { ...this.state.preferences, ...patch };
    savePreferences(preferences);
    this.applyDomPreferences(preferences);
    this.setState({ preferences });
    this.touchActivity();
  }

  setFilter(patch: Partial<FilterState>): void {
    this.setState({ filter: { ...this.state.filter, ...patch } });
  }

  getAllTags(): string[] {
    const set = new Set<string>();
    for (const token of this.state.tokens) {
      const tag = token.tag.trim();
      if (tag) set.add(tag);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }

  getVisibleTokens(): TotpToken[] {
    const { query, tag } = this.state.filter;
    const q = query.trim().toLowerCase();

    const filtered = this.state.tokens.filter((token) => {
      if (tag === "PINNED" && !token.pinned) return false;
      if (tag !== "ALL" && tag !== "PINNED" && token.tag !== tag) return false;
      if (!q) return true;
      return (
        token.issuer.toLowerCase().includes(q) ||
        token.account.toLowerCase().includes(q) ||
        token.tag.toLowerCase().includes(q)
      );
    });

    return [...filtered.filter((item) => item.pinned), ...filtered.filter((item) => !item.pinned)];
  }

  /* ── Zero-Knowledge Server Sync ── */

  async initSync(): Promise<void> {
    const health = await checkServerHealth();
    this.setSyncState({
      available: health.available,
      serverHasVault: health.hasVault,
      remoteVersion: health.version,
    });
    if (!health.available || !this.syncConfig.enabled || !this.syncConfig.token) return;

    // If locked and server has a newer encrypted vault, refresh local ciphertext before unlock
    if (this.state.locked && health.hasVault && health.version > this.syncConfig.version) {
      try {
        const pulled = await pullRemoteVault(this.syncConfig.token);
        if (pulled.status === "ok") {
          this.applyPulledEnvelopeLocked(pulled.record);
        }
      } catch {
        // Non-fatal on startup
      }
    }
  }

  private applyPulledEnvelopeLocked(record: RemoteVaultRecord): void {
    this.encryptedEnvelope = record.envelope;
    saveEncryptedVault(record.envelope);
    this.conflictRecord = null;
    this.syncConfig = {
      ...this.syncConfig,
      enabled: true,
      version: record.version,
      lastSyncedAt: Date.now(),
    };
    saveSyncConfig(this.syncConfig);
    this.setState({
      tokens: [],
      vaultMode: "encrypted",
      locked: true,
      sync: {
        ...this.state.sync,
        enabled: true,
        serverHasVault: true,
        version: record.version,
        remoteVersion: record.version,
        status: "synced",
        lastSyncedAt: this.syncConfig.lastSyncedAt,
      },
    });
  }

  async pullInitialRemoteVault(syncToken: string): Promise<void> {
    const clean = syncToken.trim();
    if (clean.length < 12) throw new Error(t(this.locale(), "toastSyncUnauthorized"));
    this.setSyncState({ status: "syncing" });
    const res = await pullRemoteVault(clean);
    if (res.status === "unauthorized") {
      this.setSyncState({ status: "error" });
      throw new Error(t(this.locale(), "toastSyncUnauthorized"));
    }
    if (res.status === "empty") {
      this.setSyncState({ status: "idle", serverHasVault: false });
      throw new Error("Server has no vault yet");
    }
    this.syncConfig = {
      enabled: true,
      token: clean,
      version: res.record.version,
      lastSyncedAt: Date.now(),
    };
    this.applyPulledEnvelopeLocked(res.record);
    this.showToast(t(this.locale(), "toastSyncPulled", { v: res.record.version }), "success");
  }

  async enableSync(syncToken: string): Promise<void> {
    const clean = syncToken.trim();
    if (clean.length < 12) throw new Error(t(this.locale(), "toastSyncUnauthorized"));
    if (this.state.vaultMode !== "encrypted" || !this.encryptedEnvelope) {
      throw new Error(t(this.locale(), "syncNeedEnc"));
    }
    this.syncConfig = {
      enabled: true,
      token: clean,
      version: this.syncConfig.version,
      lastSyncedAt: this.syncConfig.lastSyncedAt,
    };
    saveSyncConfig(this.syncConfig);
    this.setSyncState({ enabled: true });
    await this.syncNow();
  }

  disableSync(): void {
    this.syncConfig = { enabled: false, token: "", version: 0, lastSyncedAt: null };
    this.conflictRecord = null;
    clearSyncConfig();
    this.setSyncState({ enabled: false, status: "idle", lastSyncedAt: null });
    this.showToast(t(this.locale(), "toastSyncDisabled"), "neutral");
  }

  async syncNow(silent = false): Promise<void> {
    if (!this.syncConfig.enabled || !this.syncConfig.token) return;
    if (this.state.vaultMode !== "encrypted" || !this.encryptedEnvelope) return;

    this.setSyncState({ status: "syncing" });
    try {
      const pushed = await pushRemoteVault(
        this.syncConfig.token,
        this.encryptedEnvelope,
        this.syncConfig.version,
      );
      if (pushed.status === "unauthorized") {
        this.setSyncState({ status: "error" });
        this.showToast(t(this.locale(), "toastSyncUnauthorized"), "error");
        return;
      }
      if (pushed.status === "conflict") {
        this.conflictRecord = pushed.latest;
        this.setSyncState({
          status: "conflict",
          serverHasVault: true,
          remoteVersion: pushed.latest.version,
        });
        this.showToast(t(this.locale(), "toastSyncConflict", { v: pushed.latest.version }), "warn");
        return;
      }
      this.conflictRecord = null;
      this.syncConfig = {
        ...this.syncConfig,
        version: pushed.version,
        lastSyncedAt: Date.now(),
      };
      saveSyncConfig(this.syncConfig);
      this.setSyncState({
        status: "synced",
        serverHasVault: true,
        version: pushed.version,
        remoteVersion: pushed.version,
        lastSyncedAt: this.syncConfig.lastSyncedAt,
      });
      if (!silent) {
        this.showToast(t(this.locale(), "toastSyncOk", { v: pushed.version }), "success");
      }
    } catch {
      this.setSyncState({ status: "error" });
      if (!silent) this.showToast(t(this.locale(), "syncStatusError"), "error");
    }
  }

  async resolveConflictUseRemote(): Promise<void> {
    if (!this.conflictRecord) {
      const pulled = await pullRemoteVault(this.syncConfig.token);
      if (pulled.status !== "ok") return;
      this.conflictRecord = pulled.record;
    }
    const rec = this.conflictRecord;
    this.applyPulledEnvelopeLocked(rec);
    this.showToast(t(this.locale(), "toastSyncPulled", { v: rec.version }), "success");
  }

  async resolveConflictPushLocal(): Promise<void> {
    if (this.conflictRecord) {
      this.syncConfig = { ...this.syncConfig, version: this.conflictRecord.version };
      saveSyncConfig(this.syncConfig);
    }
    await this.syncNow();
  }

  /* ── Local Persistence ── */

  private async persistTokens(tokens: TotpToken[]): Promise<void> {
    if (this.state.vaultMode === "encrypted") {
      if (!this.derivedKey) throw new Error("Vault is locked");
      const envelope = await encryptVaultWithKey({ version: 1, tokens }, this.derivedKey);
      this.encryptedEnvelope = envelope;
      saveEncryptedVault(envelope);
      if (this.state.sync.available && this.syncConfig.enabled) {
        void this.syncNow(true);
      }
    } else {
      savePlainVault(tokens);
    }
  }

  async addTokens(drafts: ParsedTokenDraft[]): Promise<number> {
    const now = Date.now();
    const additions: TotpToken[] = drafts.map((d, idx) => ({
      id: createTokenId(),
      issuer: d.issuer.trim() || "Untitled",
      account: d.account.trim() || "account",
      secret: normalizeBase32(d.secret),
      algorithm: d.algorithm,
      digits: d.digits,
      period: d.period,
      tag: d.tag?.trim() || "General",
      pinned: false,
      createdAt: now + idx,
    }));
    const nextTokens = [...additions, ...this.state.tokens];
    await this.persistTokens(nextTokens);
    this.setState({ tokens: nextTokens });
    this.touchActivity();
    const loc = this.locale();
    this.showToast(
      additions.length === 1
        ? t(loc, "toastAddedOne", { name: additions[0]?.issuer ?? "" })
        : t(loc, "toastAddedMany", { n: additions.length }),
      "success",
    );
    return additions.length;
  }

  async updateToken(
    id: string,
    patch: Partial<Omit<TotpToken, "id" | "createdAt">>,
  ): Promise<void> {
    const nextTokens = this.state.tokens.map((token) =>
      token.id === id
        ? {
            ...token,
            ...patch,
            secret: patch.secret ? normalizeBase32(patch.secret) : token.secret,
          }
        : token,
    );
    await this.persistTokens(nextTokens);
    this.setState({ tokens: nextTokens });
    this.touchActivity();
    this.showToast(t(this.locale(), "toastUpdated"), "success");
  }

  async deleteToken(id: string): Promise<void> {
    const target = this.state.tokens.find((item) => item.id === id);
    const nextTokens = this.state.tokens.filter((item) => item.id !== id);
    await this.persistTokens(nextTokens);
    this.setState({ tokens: nextTokens });
    this.touchActivity();
    if (target) this.showToast(t(this.locale(), "toastDeleted", { name: target.issuer }), "warn");
  }

  async togglePin(id: string): Promise<void> {
    const nextTokens = this.state.tokens.map((item) =>
      item.id === id ? { ...item, pinned: !item.pinned } : item,
    );
    await this.persistTokens(nextTokens);
    this.setState({ tokens: nextTokens });
    this.touchActivity();
  }

  async reorderTokens(fromId: string, toId: string): Promise<void> {
    if (fromId === toId) return;
    const list = [...this.state.tokens];
    const fromIdx = list.findIndex((item) => item.id === fromId);
    const toIdx = list.findIndex((item) => item.id === toId);
    if (fromIdx === -1 || toIdx === -1) return;
    const [moved] = list.splice(fromIdx, 1);
    if (!moved) return;
    list.splice(toIdx, 0, moved);
    await this.persistTokens(list);
    this.setState({ tokens: list });
    this.touchActivity();
  }

  async loadDemoVault(): Promise<void> {
    const demos = createDemoTokens();
    const nextTokens = [...this.state.tokens, ...demos];
    await this.persistTokens(nextTokens);
    this.setState({ tokens: nextTokens, filter: { query: "", tag: "ALL" } });
    this.touchActivity();
    this.showToast(t(this.locale(), "toastDemoLoaded", { n: demos.length }), "success");
  }

  async enableEncryption(password: string): Promise<void> {
    const payload: VaultPayload = { version: 1, tokens: this.state.tokens };
    const { envelope, derived } = await encryptVault(payload, password);
    this.derivedKey = derived;
    this.encryptedEnvelope = envelope;
    saveEncryptedVault(envelope);
    this.setState({ vaultMode: "encrypted", locked: false });
    this.touchActivity();
    this.showToast(t(this.locale(), "toastEncEnabled"), "success");
  }

  async unlockVault(password: string): Promise<void> {
    if (!this.encryptedEnvelope) throw new Error("No encrypted vault found");
    const { payload, derived } = await decryptVault(this.encryptedEnvelope, password);
    this.derivedKey = derived;
    this.setState({ tokens: payload.tokens, locked: false });
    this.touchActivity();
    this.showToast(t(this.locale(), "toastUnlocked", { n: payload.tokens.length }), "success");
  }

  lockVault(reason?: string): void {
    if (this.state.vaultMode !== "encrypted") return;
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.derivedKey = null;
    this.setState({ tokens: [], locked: true, copiedTokenId: null });
    this.showToast(reason ?? t(this.locale(), "toastLocked"), "neutral");
  }

  async changeMasterPassword(currentPassword: string, newPassword: string): Promise<void> {
    if (!this.encryptedEnvelope) throw new Error("Encryption is not enabled");
    await decryptVault(this.encryptedEnvelope, currentPassword);
    const { envelope, derived } = await encryptVault(
      { version: 1, tokens: this.state.tokens },
      newPassword,
    );
    this.derivedKey = derived;
    this.encryptedEnvelope = envelope;
    saveEncryptedVault(envelope);
    if (this.state.sync.available && this.syncConfig.enabled) {
      void this.syncNow(true);
    }
    this.touchActivity();
    this.showToast(t(this.locale(), "toastPwChanged"), "success");
  }

  async disableEncryption(currentPassword: string): Promise<void> {
    if (!this.encryptedEnvelope) throw new Error("Encryption is not enabled");
    await decryptVault(this.encryptedEnvelope, currentPassword);
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.derivedKey = null;
    this.encryptedEnvelope = null;
    if (this.syncConfig.enabled) {
      this.syncConfig = { enabled: false, token: "", version: 0, lastSyncedAt: null };
      clearSyncConfig();
    }
    savePlainVault(this.state.tokens);
    this.setState({
      vaultMode: "plain",
      locked: false,
      sync: { ...this.state.sync, enabled: false, status: "idle" },
    });
    this.showToast(t(this.locale(), "toastEncDisabled"), "warn");
  }

  async exportEncryptedBackup(password?: string): Promise<EncryptedVaultEnvelope> {
    const payload: VaultPayload = {
      version: 1,
      exportedAt: Date.now(),
      tokens: this.state.tokens,
    };
    if (password) {
      const { envelope } = await encryptVault(payload, password);
      return envelope;
    }
    if (this.derivedKey) return encryptVaultWithKey(payload, this.derivedKey);
    throw new Error("Backup password required");
  }

  async importEncryptedBackup(
    envelope: EncryptedVaultEnvelope,
    password: string,
    mode: "merge" | "replace",
  ): Promise<number> {
    const { payload } = await decryptVault(envelope, password);
    const incoming = payload.tokens.map((item) => ({
      ...item,
      id: createTokenId(),
      secret: normalizeBase32(item.secret),
    }));
    const nextTokens = mode === "replace" ? incoming : [...incoming, ...this.state.tokens];
    await this.persistTokens(nextTokens);
    this.setState({ tokens: nextTokens });
    this.touchActivity();
    this.showToast(
      t(this.locale(), mode === "replace" ? "toastImportedReplace" : "toastImportedMerge", {
        n: incoming.length,
      }),
      "success",
    );
    return incoming.length;
  }

  resetVault(): void {
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.derivedKey = null;
    this.encryptedEnvelope = null;
    this.conflictRecord = null;
    this.syncConfig = { enabled: false, token: "", version: 0, lastSyncedAt: null };
    clearStoredVault();
    clearSyncConfig();
    this.setState({
      tokens: [],
      vaultMode: "plain",
      locked: false,
      filter: { query: "", tag: "ALL" },
      copiedTokenId: null,
      sync: { ...this.state.sync, enabled: false, version: 0, status: "idle", lastSyncedAt: null },
    });
    this.showToast(t(this.locale(), "toastReset"), "warn");
  }
}
