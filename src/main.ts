import "./styles/tokens.css";
import "./styles/app.css";

import { TotpReadingCache } from "./core/ticker";
import { t } from "./i18n";
import { TaktStore } from "./state/store";
import { DialogController } from "./ui/dialog.controller";
import { bindAppEvents } from "./ui/events";
import { escapeHtml } from "./ui/icons";
import {
  patchCopiedCardState,
  patchTokenCardReadings,
  renderTokenGrid,
  renderToolbar,
} from "./ui/grid.view";
import { renderHeader, renderInsecureBanner, updateMasterChronometer } from "./ui/header.view";
import { renderLockScreen } from "./ui/lock.view";
import { copyToClipboard } from "./utils/browser";

const appEl = document.querySelector<HTMLElement>("#app");
if (!appEl) throw new Error("Missing #app mount point");

const store = new TaktStore();
const ticker = new TotpReadingCache();

appEl.innerHTML = `
  <div data-shell-root></div>
  <div data-modal-root></div>
  <div class="toast-dock" data-toast-root></div>
`;

const shellRoot = appEl.querySelector<HTMLElement>("[data-shell-root]")!;
const modalRoot = appEl.querySelector<HTMLElement>("[data-modal-root]")!;
const toastRoot = appEl.querySelector<HTMLElement>("[data-toast-root]")!;
const dialogs = new DialogController(modalRoot, store);

function renderToast(): void {
  const toast = store.getState().toast;
  toastRoot.innerHTML = toast
    ? `<div class="hw-toast is-${toast.tone}" role="status" aria-live="polite">
         <span class="toast-led" aria-hidden="true"></span>
         <span>${escapeHtml(toast.text)}</span>
       </div>`
    : "";
}

function renderShell(): void {
  const state = store.getState();
  const loc = state.preferences.locale;

  const prevSearch = shellRoot.querySelector<HTMLInputElement>("[data-search-input]");
  const hadFocus = prevSearch !== null && document.activeElement === prevSearch;
  const selStart = prevSearch?.selectionStart ?? null;
  const selEnd = prevSearch?.selectionEnd ?? null;

  if (state.locked) {
    dialogs.close();
    ticker.clear();
    const iter = store.getEncryptedEnvelope()?.iterations ?? 600_000;
    shellRoot.innerHTML = `
      <div class="instrument-frame">
        ${renderHeader(state)}
        ${renderInsecureBanner(loc)}
        ${renderLockScreen(iter, loc)}
      </div>
    `;
    updateMasterChronometer(shellRoot, Date.now());
    return;
  }

  const visibleTokens = store.getVisibleTokens();
  shellRoot.innerHTML = `
    <div class="instrument-frame">
      ${renderHeader(state)}
      ${renderInsecureBanner(loc)}
      <main class="instrument-body" role="main">
        ${renderToolbar(state, store.getAllTags(), visibleTokens.length)}
        ${renderTokenGrid(state, visibleTokens, ticker.readings)}
      </main>
      <footer class="instrument-footer">
        <span>${t(loc, "footerSpec")}</span>
        <span class="shortcuts-legend">
          <kbd>/</kbd> ${t(loc, "shortcutSearch")} ·
          <kbd>N</kbd> ${t(loc, "shortcutAdd")} ·
          <kbd>1-9</kbd> ${t(loc, "shortcutCopy")} ·
          <kbd>L</kbd> ${t(loc, "shortcutLock")}
        </span>
      </footer>
    </div>
  `;

  if (hadFocus) {
    const nextSearch = shellRoot.querySelector<HTMLInputElement>("[data-search-input]");
    if (nextSearch) {
      nextSearch.focus();
      if (selStart !== null && selEnd !== null) nextSearch.setSelectionRange(selStart, selEnd);
    }
  }

  updateMasterChronometer(shellRoot, Date.now());
  patchTokenCardReadings(shellRoot, visibleTokens, ticker.readings, ticker.lastCounters);
}

async function copyTokenById(tokenId: string, useNext = false): Promise<void> {
  const token = store.getState().tokens.find((item) => item.id === tokenId);
  if (!token) return;
  const reading = await ticker.getOrCompute(token);
  await copyToClipboard(useNext ? reading.next : reading.current);
  if (typeof navigator !== "undefined" && "vibrate" in navigator) {
    navigator.vibrate(12);
  }
  store.markCopied(token.id, token.issuer, useNext);
}

bindAppEvents({
  appEl,
  shellRoot,
  store,
  dialogs,
  copyTokenById,
  onUnlocked: async () => {
    await ticker.computeAll(store.getState().tokens, Date.now(), true);
    renderShell();
  },
});

function computeStructuralKey(state: ReturnType<TaktStore["getState"]>): string {
  return JSON.stringify({
    locked: state.locked,
    mode: state.vaultMode,
    theme: state.preferences.theme,
    locale: state.preferences.locale,
    showNext: state.preferences.showNextCode,
    sync: `${state.sync.available}:${state.sync.enabled}:${state.sync.status}:${state.sync.version}`,
    filter: state.filter,
    tokens: state.tokens.map(
      (tk) => `${tk.id}:${tk.issuer}:${tk.account}:${tk.tag}:${tk.pinned}:${tk.algorithm}:${tk.digits}:${tk.period}:${tk.secret.length}`,
    ),
  });
}

let prevToastId = -1;
let prevCopiedId: string | null = null;
let prevStructuralKey = "";
store.subscribe((state) => {
  const nextToastId = state.toast?.id ?? -1;
  if (nextToastId !== prevToastId) {
    prevToastId = nextToastId;
    renderToast();
  }

  const structuralKey = computeStructuralKey(state);

  if (state.locked) {
    dialogs.close();
    ticker.clear();
  }

  if (structuralKey !== prevStructuralKey) {
    prevStructuralKey = structuralKey;
    prevCopiedId = state.copiedTokenId;
    if (state.locked) {
      renderShell();
    } else {
      void ticker.computeAll(state.tokens, Date.now(), true).then(() => renderShell());
    }
    return;
  }

  if (state.copiedTokenId !== prevCopiedId) {
    const oldCopied = prevCopiedId;
    prevCopiedId = state.copiedTokenId;
    patchCopiedCardState(shellRoot, oldCopied, state.copiedTokenId, state.preferences.locale);
  }
});

async function bootstrap(): Promise<void> {
  await store.initSync();
  const initial = store.getState();
  prevStructuralKey = computeStructuralKey(initial);
  prevCopiedId = initial.copiedTokenId;
  await ticker.computeAll(initial.tokens, Date.now(), true);
  renderShell();
  renderToast();
  store.touchActivity();
  ticker.startLoop((nowMs) => {
    updateMasterChronometer(shellRoot, nowMs);
    const state = store.getState();
    if (state.locked || state.tokens.length === 0) return null;
    return {
      tokens: state.tokens,
      afterCompute: () =>
        patchTokenCardReadings(shellRoot, store.getVisibleTokens(), ticker.readings, ticker.lastCounters),
    };
  });
}

void bootstrap();
