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
  deleteRemoteVault,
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
} from "../core/vault.crypto";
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
  lastError: string | null;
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
  private vaultRev = 0;
  private syncConfig: SyncConfig;
  private conflictRecord: RemoteVaultRecord | null = null;
  private mutationQueue: Promise<unknown> = Promise.resolve();
  private syncQueue: Promise<void> = Promise.resolve();
  private syncSeq = 0;
  private lockEpoch = 0;
  private lastSyncedCiphertext: string | null = null;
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
      lastError: null,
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
      this.vaultRev = stored.envelope.rev;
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

  /** Serialize all async vault mutations so rapid edits never race or drop updates. */
  private enqueueMutation<T>(task: () => Promise<T>): Promise<T> {
    const next = this.mutationQueue.then(task, task);
    this.mutationQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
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

  markCopied(tokenId: string, label: string, isNext = false): void {
    if (this.copiedTimer !== null) window.clearTimeout(this.copiedTimer);
    this.setState({ copiedTokenId: tokenId });
    this.showToast(
      t(this.locale(), isNext ? "toastCopiedNext" : "toastCopied", { name: label }),
      "success",
    );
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
    // If the server vault was cleared (hasVault=false), reset stale local sync version so first push uses expectedVersion=0
    if (health.available && !health.hasVault && this.syncConfig.version !== 0) {
      this.syncConfig = { ...this.syncConfig, version: 0 };
      saveSyncConfig(this.syncConfig);
    }
    const isBehind =
      health.available &&
      this.syncConfig.enabled &&
      health.hasVault &&
      health.version > this.syncConfig.version;

    // Never overwrite local ciphertext automatically before user decrypts & verifies remote envelope
    this.setSyncState({
      available: health.available,
      serverHasVault: health.hasVault,
      version: this.syncConfig.version,
      remoteVersion: health.version,
      ...(isBehind ? { status: "conflict" } : {}),
    });
  }

  private commitVerifiedRemoteVault(
    record: RemoteVaultRecord,
    tokens: TotpToken[],
    derived: DerivedVaultKey,
    syncToken: string,
  ): void {
    this.encryptedEnvelope = record.envelope;
    this.derivedKey = derived;
    this.vaultRev = record.envelope.rev;
    this.lastSyncedCiphertext = record.envelope.ciphertext;
    this.conflictRecord = null;
    saveEncryptedVault(record.envelope);
    this.syncConfig = {
      enabled: true,
      token: syncToken,
      version: record.version,
      lastSyncedAt: Date.now(),
    };
    saveSyncConfig(this.syncConfig);
    this.setState({
      tokens,
      vaultMode: "encrypted",
      locked: false,
      sync: {
        ...this.state.sync,
        enabled: true,
        serverHasVault: true,
        version: record.version,
        remoteVersion: record.version,
        status: "synced",
        lastSyncedAt: this.syncConfig.lastSyncedAt,
        lastError: null,
      },
    });
    this.touchActivity();
  }

  async pullInitialRemoteVault(syncToken: string, masterPassword: string): Promise<void> {
    return this.enqueueMutation(async () => {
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

      // Decrypt and verify in memory FIRST before overwriting localStorage!
      let decrypted: { payload: VaultPayload; derived: DerivedVaultKey };
      try {
        decrypted = await decryptVault(res.record.envelope, masterPassword, this.vaultRev);
      } catch (err) {
        this.setSyncState({ status: this.syncConfig.enabled ? "conflict" : "idle" });
        throw err;
      }

      this.commitVerifiedRemoteVault(res.record, decrypted.payload.tokens, decrypted.derived, clean);
      this.showToast(t(this.locale(), "toastSyncPulled", { v: res.record.version }), "success");
    });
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
    this.syncSeq++;
    this.syncConfig = { enabled: false, token: "", version: 0, lastSyncedAt: null };
    this.conflictRecord = null;
    this.lastSyncedCiphertext = null;
    clearSyncConfig();
    this.setSyncState({ enabled: false, status: "idle", lastSyncedAt: null, lastError: null });
    this.showToast(t(this.locale(), "toastSyncDisabled"), "neutral");
  }

  /** Serialize all PUT pushes and ignore stale responses so rapid edits never self-conflict. */
  syncNow(silent = false): Promise<void> {
    const requestSeq = ++this.syncSeq;
    const run = async (): Promise<void> => {
      if (requestSeq < this.syncSeq) return; // Coalesce: a newer push is already queued
      if (!this.syncConfig.enabled || !this.syncConfig.token) return;
      if (this.state.vaultMode !== "encrypted" || !this.encryptedEnvelope) return;

      const envelope = this.encryptedEnvelope;
      const expectedVersion = this.syncConfig.version;
      const token = this.syncConfig.token;

      if (silent && this.lastSyncedCiphertext === envelope.ciphertext) {
        if (this.state.sync.status === "syncing") {
          this.setSyncState({ status: "synced" });
        }
        return;
      }

      this.setSyncState({ status: "syncing", lastError: null });
      try {
        const pushed = await pushRemoteVault(token, envelope, expectedVersion);
        // If sync was disabled while this PUT was in flight, discard response cleanly
        if (!this.syncConfig.enabled || this.syncConfig.token !== token) return;

        if (pushed.status === "ok") {
          // Always record server-committed version even when a newer push is queued,
          // so the next queued PUT uses this updated expectedVersion instead of colliding with 409.
          this.conflictRecord = null;
          if (envelope.ciphertext === this.encryptedEnvelope?.ciphertext) {
            this.lastSyncedCiphertext = envelope.ciphertext;
          }
          const nextVer = Math.max(this.syncConfig.version, pushed.version);
          this.syncConfig = {
            ...this.syncConfig,
            version: nextVer,
            lastSyncedAt: Date.now(),
          };
          saveSyncConfig(this.syncConfig);

          if (requestSeq < this.syncSeq) {
            // A newer local edit is already queued; advance version silently and keep syncing status
            this.setSyncState({
              serverHasVault: true,
              version: nextVer,
              remoteVersion: Math.max(this.state.sync.remoteVersion, nextVer),
              lastSyncedAt: this.syncConfig.lastSyncedAt,
              lastError: null,
            });
            return;
          }

          this.setSyncState({
            status: "synced",
            serverHasVault: true,
            version: nextVer,
            remoteVersion: nextVer,
            lastSyncedAt: this.syncConfig.lastSyncedAt,
            lastError: null,
          });
          if (!silent) {
            this.showToast(t(this.locale(), "toastSyncOk", { v: nextVer }), "success");
          }
          return;
        }

        if (requestSeq < this.syncSeq) return; // Superseded error/conflict; newer push will re-evaluate

        if (pushed.status === "unauthorized") {
          const msg = t(this.locale(), "toastSyncUnauthorized");
          this.setSyncState({ status: "error", lastError: msg });
          this.showToast(msg, "error");
          return;
        }
        if (pushed.status === "conflict") {
          this.conflictRecord = pushed.latest;
          this.setSyncState({
            status: "conflict",
            serverHasVault: true,
            remoteVersion: pushed.latest.version,
            lastError: null,
          });
          this.showToast(
            t(this.locale(), "toastSyncConflict", { v: pushed.latest.version }),
            "warn",
          );
          return;
        }
      } catch (err) {
        if (requestSeq < this.syncSeq) return;
        const msg = err instanceof Error ? err.message : t(this.locale(), "syncStatusError");
        this.setSyncState({ status: "error", lastError: msg });
        if (!silent) this.showToast(msg, "error");
      }
    };

    const next = this.syncQueue.then(run, run);
    this.syncQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async resolveConflictUseRemote(masterPassword: string): Promise<void> {
    return this.enqueueMutation(async () => {
      let rec = this.conflictRecord;
      if (!rec) {
        const pulled = await pullRemoteVault(this.syncConfig.token);
        if (pulled.status !== "ok") {
          throw new Error(t(this.locale(), "syncStatusError"));
        }
        rec = pulled.record;
      }

      // Verify decryption & anti-rollback BEFORE replacing localStorage!
      const { payload, derived } = await decryptVault(rec.envelope, masterPassword, this.vaultRev);
      this.commitVerifiedRemoteVault(rec, payload.tokens, derived, this.syncConfig.token);
      this.showToast(t(this.locale(), "toastSyncPulled", { v: rec.version }), "success");
    });
  }

  async resolveConflictPushLocal(): Promise<void> {
    if (this.conflictRecord) {
      this.syncConfig = { ...this.syncConfig, version: this.conflictRecord.version };
      saveSyncConfig(this.syncConfig);
    } else if (this.state.sync.remoteVersion > this.syncConfig.version) {
      this.syncConfig = { ...this.syncConfig, version: this.state.sync.remoteVersion };
      saveSyncConfig(this.syncConfig);
    }
    this.lastSyncedCiphertext = null;
    await this.syncNow();
  }

  /* ── Local Persistence ── */

  /** Persist tokens and return false if the vault was locked/reset while awaiting Web Crypto. */
  private async persistTokens(tokens: TotpToken[], epoch: number): Promise<boolean> {
    if (epoch !== this.lockEpoch) return false;
    if (this.state.vaultMode === "encrypted") {
      const key = this.derivedKey;
      if (!key || this.state.locked) throw new Error("Vault is locked");
      const nextRev = this.vaultRev + 1;
      const envelope = await encryptVaultWithKey({ version: 2, rev: nextRev, tokens }, key);
      if (epoch !== this.lockEpoch) return false;
      this.vaultRev = nextRev;
      this.encryptedEnvelope = envelope;
      saveEncryptedVault(envelope);
      if (this.state.sync.available && this.syncConfig.enabled) {
        void this.syncNow(true);
      }
      return true;
    }
    savePlainVault(tokens);
    return true;
  }

  async addTokens(drafts: ParsedTokenDraft[]): Promise<number> {
    return this.enqueueMutation(async () => {
      const epoch = this.lockEpoch;
      if (this.state.locked) return 0;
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
      if (!(await this.persistTokens(nextTokens, epoch))) return 0;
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
    });
  }

  async updateToken(
    id: string,
    patch: Partial<Omit<TotpToken, "id" | "createdAt">>,
  ): Promise<void> {
    return this.enqueueMutation(async () => {
      const epoch = this.lockEpoch;
      if (this.state.locked) return;
      const nextTokens = this.state.tokens.map((token) =>
        token.id === id
          ? {
              ...token,
              ...patch,
              secret: patch.secret ? normalizeBase32(patch.secret) : token.secret,
            }
          : token,
      );
      if (!(await this.persistTokens(nextTokens, epoch))) return;
      this.setState({ tokens: nextTokens });
      this.touchActivity();
      this.showToast(t(this.locale(), "toastUpdated"), "success");
    });
  }

  async deleteToken(id: string): Promise<void> {
    return this.enqueueMutation(async () => {
      const epoch = this.lockEpoch;
      if (this.state.locked) return;
      const target = this.state.tokens.find((item) => item.id === id);
      const nextTokens = this.state.tokens.filter((item) => item.id !== id);
      if (!(await this.persistTokens(nextTokens, epoch))) return;
      this.setState({ tokens: nextTokens });
      this.touchActivity();
      if (target) this.showToast(t(this.locale(), "toastDeleted", { name: target.issuer }), "warn");
    });
  }

  async togglePin(id: string): Promise<void> {
    return this.enqueueMutation(async () => {
      const epoch = this.lockEpoch;
      if (this.state.locked) return;
      const nextTokens = this.state.tokens.map((item) =>
        item.id === id ? { ...item, pinned: !item.pinned } : item,
      );
      if (!(await this.persistTokens(nextTokens, epoch))) return;
      this.setState({ tokens: nextTokens });
      this.touchActivity();
    });
  }

  async reorderTokens(fromId: string, toId: string): Promise<void> {
    if (fromId === toId) return;
    return this.enqueueMutation(async () => {
      const epoch = this.lockEpoch;
      if (this.state.locked) return;
      const list = [...this.state.tokens];
      const fromIdx = list.findIndex((item) => item.id === fromId);
      const toIdx = list.findIndex((item) => item.id === toId);
      if (fromIdx === -1 || toIdx === -1) return;
      const [moved] = list.splice(fromIdx, 1);
      if (!moved) return;
      list.splice(toIdx, 0, moved);
      if (!(await this.persistTokens(list, epoch))) return;
      this.setState({ tokens: list });
      this.touchActivity();
    });
  }

  async loadDemoVault(): Promise<void> {
    return this.enqueueMutation(async () => {
      const epoch = this.lockEpoch;
      if (this.state.locked) return;
      const demos = createDemoTokens();
      const nextTokens = [...this.state.tokens, ...demos];
      if (!(await this.persistTokens(nextTokens, epoch))) return;
      this.setState({ tokens: nextTokens, filter: { query: "", tag: "ALL" } });
      this.touchActivity();
      this.showToast(t(this.locale(), "toastDemoLoaded", { n: demos.length }), "success");
    });
  }

  async enableEncryption(password: string): Promise<void> {
    return this.enqueueMutation(async () => {
      const epoch = this.lockEpoch;
      const nextRev = Math.max(1, this.vaultRev + 1);
      const payload: VaultPayload = { version: 2, rev: nextRev, tokens: this.state.tokens };
      const { envelope, derived } = await encryptVault(payload, password);
      if (epoch !== this.lockEpoch) return;
      this.derivedKey = derived;
      this.encryptedEnvelope = envelope;
      this.vaultRev = nextRev;
      saveEncryptedVault(envelope);
      this.setState({ vaultMode: "encrypted", locked: false });
      this.touchActivity();
      this.showToast(t(this.locale(), "toastEncEnabled"), "success");
    });
  }

  async unlockVault(password: string): Promise<void> {
    return this.enqueueMutation(async () => {
      const epoch = this.lockEpoch;
      if (!this.encryptedEnvelope) throw new Error("No encrypted vault found");
      const { payload, derived } = await decryptVault(this.encryptedEnvelope, password);
      if (epoch !== this.lockEpoch) return;
      this.derivedKey = derived;
      this.vaultRev = payload.rev;
      this.setState({ tokens: payload.tokens, locked: false });
      this.touchActivity();
      this.showToast(t(this.locale(), "toastUnlocked", { n: payload.tokens.length }), "success");
    });
  }

  lockVault(reason?: string): void {
    if (this.state.vaultMode !== "encrypted") return;
    this.lockEpoch++;
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.derivedKey = null;
    this.setState({ tokens: [], locked: true, copiedTokenId: null });
    this.showToast(reason ?? t(this.locale(), "toastLocked"), "neutral");
  }

  async changeMasterPassword(currentPassword: string, newPassword: string): Promise<void> {
    return this.enqueueMutation(async () => {
      const epoch = this.lockEpoch;
      if (this.state.locked || !this.encryptedEnvelope) throw new Error("Encryption is not enabled");
      await decryptVault(this.encryptedEnvelope, currentPassword);
      if (epoch !== this.lockEpoch) return;
      const nextRev = this.vaultRev + 1;
      const { envelope, derived } = await encryptVault(
        { version: 2, rev: nextRev, tokens: this.state.tokens },
        newPassword,
      );
      if (epoch !== this.lockEpoch) return;
      this.derivedKey = derived;
      this.encryptedEnvelope = envelope;
      this.vaultRev = nextRev;
      saveEncryptedVault(envelope);
      if (this.state.sync.available && this.syncConfig.enabled) {
        void this.syncNow(true);
      }
      this.touchActivity();
      this.showToast(t(this.locale(), "toastPwChanged"), "success");
    });
  }

  async disableEncryption(currentPassword: string): Promise<void> {
    return this.enqueueMutation(async () => {
      const epoch = this.lockEpoch;
      if (this.state.locked || !this.encryptedEnvelope) throw new Error("Encryption is not enabled");
      await decryptVault(this.encryptedEnvelope, currentPassword);
      if (epoch !== this.lockEpoch) return;
      if (this.idleTimer !== null) {
        window.clearTimeout(this.idleTimer);
        this.idleTimer = null;
      }
      this.syncSeq++;
      this.derivedKey = null;
      this.encryptedEnvelope = null;
      this.vaultRev = 0;
      this.lastSyncedCiphertext = null;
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
    });
  }

  async exportEncryptedBackup(password?: string): Promise<EncryptedVaultEnvelope> {
    const payload: VaultPayload = {
      version: 2,
      rev: Math.max(1, this.vaultRev),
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
    return this.enqueueMutation(async () => {
      const epoch = this.lockEpoch;
      if (this.state.locked) return 0;
      const { payload } = await decryptVault(envelope, password);
      if (epoch !== this.lockEpoch) return 0;
      const incoming = payload.tokens.map((item) => ({
        ...item,
        id: createTokenId(),
        secret: normalizeBase32(item.secret),
      }));
      const nextTokens = mode === "replace" ? incoming : [...incoming, ...this.state.tokens];
      if (!(await this.persistTokens(nextTokens, epoch))) return 0;
      this.setState({ tokens: nextTokens });
      this.touchActivity();
      this.showToast(
        t(this.locale(), mode === "replace" ? "toastImportedReplace" : "toastImportedMerge", {
          n: incoming.length,
        }),
        "success",
      );
      return incoming.length;
    });
  }

  async resetVault(alsoDeleteServer = false): Promise<void> {
    return this.enqueueMutation(async () => {
      this.lockEpoch++;
      if (this.idleTimer !== null) {
        window.clearTimeout(this.idleTimer);
        this.idleTimer = null;
      }
      let serverDeleted = false;
      if (alsoDeleteServer && this.syncConfig.enabled && this.syncConfig.token) {
        const res = await deleteRemoteVault(this.syncConfig.token);
        if (res === "unauthorized") {
          throw new Error(t(this.locale(), "toastSyncUnauthorized"));
        }
        serverDeleted = true;
      }
      this.syncSeq++;
      this.derivedKey = null;
      this.encryptedEnvelope = null;
      this.vaultRev = 0;
      this.conflictRecord = null;
      this.lastSyncedCiphertext = null;
      this.syncConfig = { enabled: false, token: "", version: 0, lastSyncedAt: null };
      clearStoredVault();
      clearSyncConfig();
      this.setState({
        tokens: [],
        vaultMode: "plain",
        locked: false,
        filter: { query: "", tag: "ALL" },
        copiedTokenId: null,
        sync: {
          ...this.state.sync,
          enabled: false,
          serverHasVault: serverDeleted ? false : this.state.sync.serverHasVault,
          version: 0,
          remoteVersion: serverDeleted ? 0 : this.state.sync.remoteVersion,
          status: "idle",
          lastSyncedAt: null,
        },
      });
      this.showToast(t(this.locale(), serverDeleted ? "toastResetWithServer" : "toastReset"), "warn");
    });
  }
}
