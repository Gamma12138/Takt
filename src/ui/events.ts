import { t } from "../i18n";
import type { TaktStore } from "../state/store";
import type { DialogController } from "./dialog.controller";

export interface EventDeps {
  appEl: HTMLElement;
  shellRoot: HTMLElement;
  store: TaktStore;
  dialogs: DialogController;
  copyTokenById: (id: string, useNext?: boolean) => Promise<void>;
  onUnlocked: () => Promise<void>;
}

export function bindAppEvents(deps: EventDeps): void {
  const { appEl, shellRoot, store, dialogs, copyTokenById, onUnlocked } = deps;
  let dragSourceId: string | null = null;

  appEl.addEventListener("click", async (ev) => {
    const target = ev.target as HTMLElement;
    store.touchActivity();

    if (target.closest("[data-close-dialog]")) {
      dialogs.close();
      return;
    }

    const actionEl = target.closest<HTMLElement>("[data-action]");
    if (actionEl) {
      const action = actionEl.dataset.action;
      if (action === "toggle-theme") store.toggleTheme();
      else if (action === "toggle-locale") store.toggleLocale();
      else if (action === "open-add") dialogs.openAddEdit(null);
      else if (action === "open-vault") dialogs.openVaultSettings();
      else if (action === "lock-vault") store.lockVault();
      else if (action === "load-demo") await store.loadDemoVault();
      else if (action === "clear-search") store.setFilter({ query: "" });
      else if (action === "reset-filter") store.setFilter({ query: "", tag: "ALL" });
      else if (action === "toggle-pw-visibility") {
        const input = actionEl.closest(".password-wrap")?.querySelector<HTMLInputElement>("input");
        if (input) input.type = input.type === "password" ? "text" : "password";
      } else if (action === "reset-locked-vault") {
        const loc = store.locale();
        const ok = await dialogs.confirm({
          title: t(loc, "dangerTitle"),
          message: t(loc, "lockResetConfirm"),
          confirmLabel: t(loc, "dangerBtn"),
          cancelLabel: t(loc, "cancel"),
          danger: true,
        });
        if (ok) store.resetVault();
      }
      return;
    }

    const filterBtn = target.closest<HTMLElement>("[data-filter-tag]");
    if (filterBtn?.dataset.filterTag) {
      store.setFilter({ tag: filterBtn.dataset.filterTag });
      return;
    }

    const tokenActionEl = target.closest<HTMLElement>("[data-token-action]");
    if (tokenActionEl) {
      ev.stopPropagation();
      const id = tokenActionEl.dataset.id ?? "";
      const act = tokenActionEl.dataset.tokenAction;
      if (act === "more") dialogs.openTokenActions(id);
      else if (act === "pin") await store.togglePin(id);
      else if (act === "qr") await dialogs.openQrExport(id);
      else if (act === "edit") {
        const found = store.getState().tokens.find((item) => item.id === id) ?? null;
        if (found) dialogs.openAddEdit(found);
      } else if (act === "delete") {
        const found = store.getState().tokens.find((item) => item.id === id);
        if (found) {
          const loc = store.locale();
          const ok = await dialogs.confirm({
            title: t(loc, "deleteTitle"),
            message: t(loc, "deleteConfirm", { issuer: found.issuer, account: found.account }),
            confirmLabel: t(loc, "deleteTitle"),
            cancelLabel: t(loc, "cancel"),
            danger: true,
          });
          if (ok) await store.deleteToken(id);
        }
      }
      return;
    }

    const copyNextEl = target.closest<HTMLElement>("[data-copy-next]");
    if (copyNextEl?.dataset.id) {
      ev.stopPropagation();
      await copyTokenById(copyNextEl.dataset.id, true);
      return;
    }

    if (target.closest('[data-no-copy="true"]')) return;

    const card = target.closest<HTMLElement>(".token-module[data-token-id]");
    if (card?.dataset.tokenId) await copyTokenById(card.dataset.tokenId, false);
  });

  appEl.addEventListener("input", (ev) => {
    const target = ev.target as HTMLElement;
    if (target.matches("[data-search-input]")) {
      store.setFilter({ query: (target as HTMLInputElement).value });
    }
  });

  appEl.addEventListener("submit", async (ev) => {
    const form = ev.target as HTMLFormElement;
    if (form.dataset.form !== "unlock-vault") return;
    ev.preventDefault();
    const pw = String(new FormData(form).get("password") ?? "");
    const errEl = form.querySelector<HTMLElement>("[data-lock-error]");
    const btn = form.querySelector<HTMLButtonElement>("[data-lock-submit]");
    if (btn) btn.disabled = true;
    try {
      await store.unlockVault(pw);
      await onUnlocked();
    } catch (err) {
      if (errEl) {
        errEl.textContent = err instanceof Error ? err.message : "Error";
        errEl.hidden = false;
      }
      const chassis = form.closest<HTMLElement>(".lock-chassis");
      chassis?.classList.remove("is-shaking");
      void chassis?.offsetWidth;
      chassis?.classList.add("is-shaking");
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  appEl.addEventListener("pointerdown", (ev) => {
    const handle = (ev.target as HTMLElement).closest(".drag-handle");
    const card = handle?.closest<HTMLElement>(".token-module[data-token-id]");
    if (card) card.draggable = true;
  });

  const clearDraggable = () => {
    appEl.querySelectorAll<HTMLElement>(".token-module[draggable='true']").forEach((el) => {
      el.draggable = false;
    });
  };

  window.addEventListener("pointerup", clearDraggable);
  window.addEventListener("pointercancel", clearDraggable);

  appEl.addEventListener("dragstart", (ev) => {
    const card = (ev.target as HTMLElement).closest<HTMLElement>(".token-module[data-token-id]");
    if (!card?.dataset.tokenId || !card.draggable) {
      ev.preventDefault();
      return;
    }
    dragSourceId = card.dataset.tokenId;
    card.classList.add("is-dragging");
    ev.dataTransfer?.setData("text/plain", dragSourceId);
  });

  appEl.addEventListener("dragover", (ev) => {
    const card = (ev.target as HTMLElement).closest<HTMLElement>(".token-module[data-token-id]");
    if (!card || !dragSourceId || card.dataset.tokenId === dragSourceId) return;
    ev.preventDefault();
    card.classList.add("is-drop-target");
  });

  appEl.addEventListener("dragleave", (ev) => {
    (ev.target as HTMLElement)
      .closest<HTMLElement>(".token-module[data-token-id]")
      ?.classList.remove("is-drop-target");
  });

  appEl.addEventListener("drop", async (ev) => {
    const card = (ev.target as HTMLElement).closest<HTMLElement>(".token-module[data-token-id]");
    card?.classList.remove("is-drop-target");
    if (!card?.dataset.tokenId || !dragSourceId) return;
    ev.preventDefault();
    const from = dragSourceId;
    dragSourceId = null;
    await store.reorderTokens(from, card.dataset.tokenId);
  });

  appEl.addEventListener("dragend", () => {
    dragSourceId = null;
    clearDraggable();
    appEl.querySelectorAll(".is-dragging, .is-drop-target").forEach((el) => {
      el.classList.remove("is-dragging", "is-drop-target");
    });
  });

  window.addEventListener("keydown", async (ev) => {
    const state = store.getState();
    if (state.locked) return;
    const tag = document.activeElement?.tagName.toLowerCase();
    const isTyping = tag === "input" || tag === "textarea" || tag === "select";

    if (ev.key === "Escape") {
      if (!dialogs.hasOpenDialog() && state.filter.query) store.setFilter({ query: "" });
      return;
    }

    if (isTyping || ev.metaKey || ev.ctrlKey || ev.altKey) return;

    if (ev.key.toLowerCase() === "l" && state.vaultMode === "encrypted") {
      ev.preventDefault();
      store.lockVault();
      return;
    }

    if (dialogs.hasOpenDialog()) return;

    if (ev.key === "/") {
      ev.preventDefault();
      shellRoot.querySelector<HTMLInputElement>("[data-search-input]")?.focus();
    } else if (ev.key.toLowerCase() === "n") {
      ev.preventDefault();
      dialogs.openAddEdit(null);
    } else if (/^[1-9]$/.test(ev.key)) {
      const token = store.getVisibleTokens()[Number(ev.key) - 1];
      if (token) {
        ev.preventDefault();
        await copyTokenById(token.id);
      }
    }
  });
}
