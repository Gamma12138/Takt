import { formatTotpCode } from "../core/totp";
import type { TotpComputation, TotpToken } from "../core/types";
import { t } from "../i18n";
import type { AppState } from "../state/store";
import { escapeHtml, icons } from "./icons";

function renderDialTicks(): string {
  const cx = 27;
  const cy = 27;
  const rInner = 19;
  const rOuter = 24;
  const parts: string[] = [];
  for (let i = 0; i < 30; i++) {
    const angle = ((i * 12 - 90) * Math.PI) / 180;
    const x1 = (cx + Math.cos(angle) * rInner).toFixed(2);
    const y1 = (cy + Math.sin(angle) * rInner).toFixed(2);
    const x2 = (cx + Math.cos(angle) * rOuter).toFixed(2);
    const y2 = (cy + Math.sin(angle) * rOuter).toFixed(2);
    parts.push(
      `<line class="dial-tick" data-dial-tick="${i}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" />`,
    );
  }
  return parts.join("");
}

const DIAL_TICKS_SVG = renderDialTicks();

export function renderToolbar(
  state: AppState,
  allTags: string[],
  visibleCount: number,
): string {
  const loc = state.preferences.locale;
  const { query, tag } = state.filter;
  const pinnedCount = state.tokens.filter((item) => item.pinned).length;

  const tagButtons = [
    `<button type="button" class="filter-pill ${tag === "ALL" ? "is-active" : ""}" data-filter-tag="ALL">${t(loc, "filterAll")} <span class="pill-count">${state.tokens.length}</span></button>`,
    pinnedCount > 0
      ? `<button type="button" class="filter-pill ${tag === "PINNED" ? "is-active" : ""}" data-filter-tag="PINNED">${t(loc, "filterPinned")} <span class="pill-count">${pinnedCount}</span></button>`
      : "",
    ...allTags.map((tagName) => {
      const cnt = state.tokens.filter((item) => item.tag === tagName).length;
      return `<button type="button" class="filter-pill ${tag === tagName ? "is-active" : ""}" data-filter-tag="${escapeHtml(tagName)}">${escapeHtml(tagName.toUpperCase())} <span class="pill-count">${cnt}</span></button>`;
    }),
  ].join("");

  return `
    <section class="control-deck" aria-label="${t(loc, "searchAria")}">
      <div class="search-well">
        <span class="search-ico" aria-hidden="true">${icons.search(14)}</span>
        <input
          type="search"
          id="token-search"
          name="q"
          class="search-input"
          data-search-input
          value="${escapeHtml(query)}"
          placeholder="${t(loc, "searchPlaceholder")}"
          aria-label="${t(loc, "searchAria")}"
          autocomplete="off"
          spellcheck="false"
        />
        ${
          query
            ? `<button type="button" class="search-clear" data-action="clear-search" aria-label="${t(loc, "clearSearch")}">${icons.close(13)}</button>`
            : `<kbd class="keycap" aria-hidden="true">/</kbd>`
        }
      </div>

      <div class="filter-strip" role="tablist">
        ${tagButtons}
      </div>

      <div class="deck-counter" aria-live="polite">
        <span class="mono-micro">${t(loc, "countLabel")}</span>
        <span class="counter-val">${String(visibleCount).padStart(2, "0")}/${String(state.tokens.length).padStart(2, "0")}</span>
      </div>
    </section>
  `;
}

export function renderTokenGrid(
  state: AppState,
  visibleTokens: TotpToken[],
  readings: Map<string, TotpComputation>,
): string {
  const loc = state.preferences.locale;

  if (state.tokens.length === 0) {
    return `
      <section class="empty-bay">
        <div class="empty-schematic">
          <div class="empty-dial" aria-hidden="true">
            <svg viewBox="0 0 54 54" width="56" height="56">${DIAL_TICKS_SVG}</svg>
            <span class="empty-dot"></span>
          </div>
          <div class="mono-micro">${t(loc, "emptyEyebrow")}</div>
          <h2 class="empty-title">${t(loc, "emptyTitle")}</h2>
          <p class="empty-desc">${t(loc, "emptyDesc")}</p>
          <div class="empty-actions">
            <button type="button" class="hw-btn is-primary" data-action="open-add">
              ${icons.plus(14)}
              <span>${t(loc, "emptyAdd")}</span>
            </button>
            <button type="button" class="hw-btn" data-action="load-demo">
              ${icons.sparkles(14)}
              <span>${t(loc, "emptyDemo")}</span>
            </button>
          </div>
        </div>
      </section>
    `;
  }

  if (visibleTokens.length === 0) {
    return `
      <section class="empty-bay is-compact">
        <div class="empty-schematic">
          <div class="mono-micro">${t(loc, "noMatchEyebrow")}</div>
          <h2 class="empty-title">${t(loc, "noMatchTitle")}</h2>
          <div class="empty-actions">
            <button type="button" class="hw-btn" data-action="reset-filter">${t(loc, "resetFilter")}</button>
          </div>
        </div>
      </section>
    `;
  }

  const cards = visibleTokens
    .map((token, idx) => {
      const reading = readings.get(token.id);
      const codeText = reading ? formatTotpCode(reading.current) : "--- ---";
      const nextText = reading ? formatTotpCode(reading.next) : "--- ---";
      const remSec = reading ? reading.remainingSeconds : token.period;
      const isCopied = state.copiedTokenId === token.id;
      const hotkey = idx < 9 ? `${t(loc, "copyLabel")} · #${idx + 1}` : t(loc, "copyLabel");
      const delayMs = Math.min(idx * 25, 180);

      return `
        <article
          class="token-module ${token.pinned ? "is-pinned" : ""} ${isCopied ? "is-copied" : ""}"
          data-token-id="${escapeHtml(token.id)}"
          style="--stagger:${delayMs}ms"
        >
          <div class="module-head">
            <div class="issuer-text">
              <div class="issuer-row">
                <h3 class="issuer-name">${escapeHtml(token.issuer)}</h3>
                <span class="tag-inline">${escapeHtml(token.tag.toUpperCase())}</span>
              </div>
              <p class="account-name">${escapeHtml(token.account)}</p>
            </div>

            <div class="module-tools" data-no-copy="true">
              <button
                type="button"
                class="tool-btn ${token.pinned ? "is-active" : ""}"
                data-token-action="pin"
                data-id="${escapeHtml(token.id)}"
                title="${token.pinned ? t(loc, "unpinTitle") : t(loc, "pinTitle")}"
                aria-label="${token.pinned ? t(loc, "unpinTitle") : t(loc, "pinTitle")}"
              >${icons.pin(13)}</button>
              <button
                type="button"
                class="tool-btn"
                data-token-action="qr"
                data-id="${escapeHtml(token.id)}"
                title="${t(loc, "qrTitle")}"
                aria-label="${t(loc, "qrTitle")}"
              >${icons.qr(13)}</button>
              <button
                type="button"
                class="tool-btn"
                data-token-action="edit"
                data-id="${escapeHtml(token.id)}"
                title="${t(loc, "editTitle")}"
                aria-label="${t(loc, "editTitle")}"
              >${icons.edit(13)}</button>
              <button
                type="button"
                class="tool-btn is-danger"
                data-token-action="delete"
                data-id="${escapeHtml(token.id)}"
                title="${t(loc, "deleteTitle")}"
                aria-label="${t(loc, "deleteTitle")}"
              >${icons.trash(13)}</button>
              <span class="drag-handle" title="${t(loc, "dragTitle")}" aria-hidden="true">${icons.grip(13)}</span>
            </div>

            <button
              type="button"
              class="mobile-more-btn"
              data-no-copy="true"
              data-token-action="more"
              data-id="${escapeHtml(token.id)}"
              aria-label="${t(loc, "moreActions")}"
            >${icons.more(18)}</button>
          </div>

          <div class="readout-row">
            <div class="code-stack">
              <button
                type="button"
                class="code-copy-btn"
                data-copy-current
                data-id="${escapeHtml(token.id)}"
                aria-label="${escapeHtml(token.issuer)} ${escapeHtml(token.account)} ${escapeHtml(codeText)} ${remSec}s"
              >
                <span class="totp-code ${token.digits === 8 ? "is-eight" : ""}" data-code-display>${codeText}</span>
              </button>
              ${
                state.preferences.showNextCode
                  ? `<button
                      type="button"
                      class="next-line"
                      data-no-copy="true"
                      data-copy-next
                      data-id="${escapeHtml(token.id)}"
                      data-next-pill
                      title="${t(loc, "copyNextTitle")}"
                      aria-label="${escapeHtml(token.issuer)} NEXT ${escapeHtml(nextText)}"
                    >
                      <span class="next-lbl">${t(loc, "nextLabel")}</span>
                      <span class="next-val" data-next-display>${nextText}</span>
                    </button>`
                  : ""
              }
            </div>

            <div class="dial-housing" data-dial-housing>
              <svg class="dial-svg" viewBox="0 0 54 54" width="54" height="54" aria-hidden="true">
                ${DIAL_TICKS_SVG}
              </svg>
              <span class="dial-sec" data-dial-sec>${remSec}</span>
            </div>
          </div>

          <div class="module-foot">
            <span class="spec-stamp">${escapeHtml(String(token.algorithm))} · ${escapeHtml(String(token.digits))}D · ${escapeHtml(String(token.period))}S</span>
            <span class="copy-led" data-copy-led data-hotkey="${escapeHtml(hotkey)}">
              ${
                isCopied
                  ? `${icons.check(12)} ${t(loc, "copiedLabel")}`
                  : `${icons.copy(12)} <span class="hotkey-label">${hotkey}</span><span class="tap-copy-label">${t(loc, "copyLabel")}</span>`
              }
            </span>
          </div>
        </article>
      `;
    })
    .join("");

  return `
    <section class="token-grid" data-token-grid>
      ${cards}
    </section>
  `;
}

export function patchCopiedCardState(
  root: ParentNode,
  prevId: string | null,
  nextId: string | null,
  loc: AppState["preferences"]["locale"],
): void {
  const apply = (id: string | null, copied: boolean) => {
    if (!id) return;
    const card = root.querySelector<HTMLElement>(
      `.token-module[data-token-id="${CSS.escape(id)}"]`,
    );
    if (!card) return;
    card.classList.toggle("is-copied", copied);
    const led = card.querySelector<HTMLElement>("[data-copy-led]");
    if (!led) return;
    if (copied) {
      led.innerHTML = `${icons.check(12)} ${t(loc, "copiedLabel")}`;
    } else {
      const hotkey = led.dataset.hotkey ?? t(loc, "copyLabel");
      led.innerHTML = `${icons.copy(12)} <span class="hotkey-label">${escapeHtml(hotkey)}</span><span class="tap-copy-label">${t(loc, "copyLabel")}</span>`;
    }
  };

  if (prevId && prevId !== nextId) apply(prevId, false);
  if (nextId) apply(nextId, true);
}

export function patchTokenCardReadings(
  root: ParentNode,
  tokens: TotpToken[],
  readings: Map<string, TotpComputation>,
  lastCounters: Map<string, bigint>,
): void {
  for (const token of tokens) {
    const reading = readings.get(token.id);
    if (!reading) continue;
    const card = root.querySelector<HTMLElement>(
      `.token-module[data-token-id="${CSS.escape(token.id)}"]`,
    );
    if (!card) continue;

    const prevCounter = lastCounters.get(token.id);
    const didRoll = prevCounter !== undefined && prevCounter !== reading.counter;
    lastCounters.set(token.id, reading.counter);

    const codeEl = card.querySelector<HTMLElement>("[data-code-display]");
    if (codeEl) {
      const formatted = formatTotpCode(reading.current);
      if (codeEl.textContent !== formatted) codeEl.textContent = formatted;
      if (didRoll) {
        codeEl.classList.remove("is-rolling");
        void codeEl.offsetWidth;
        codeEl.classList.add("is-rolling");
      }
    }

    const nextEl = card.querySelector<HTMLElement>("[data-next-display]");
    if (nextEl) {
      const formattedNext = formatTotpCode(reading.next);
      if (nextEl.textContent !== formattedNext) nextEl.textContent = formattedNext;
    }

    const isUrgent = reading.remainingMs <= 5_000;
    const isWarn = !isUrgent && reading.remainingMs <= 8_000;

    if (codeEl) {
      codeEl.classList.toggle("is-expiring", isUrgent);
    }

    const codeBtn = card.querySelector<HTMLButtonElement>("[data-copy-current]");
    if (codeBtn) {
      const nextLabel = `${token.issuer} ${token.account} ${formatTotpCode(reading.current)} ${reading.remainingSeconds}s`;
      if (codeBtn.getAttribute("aria-label") !== nextLabel) {
        codeBtn.setAttribute("aria-label", nextLabel);
      }
    }

    const nextPill = card.querySelector<HTMLElement>("[data-next-pill]");
    if (nextPill) {
      nextPill.classList.toggle("is-primed", isWarn || isUrgent);
      const nextAria = `${token.issuer} NEXT ${formatTotpCode(reading.next)}`;
      if (nextPill.getAttribute("aria-label") !== nextAria) {
        nextPill.setAttribute("aria-label", nextAria);
      }
    }

    const secEl = card.querySelector<HTMLElement>("[data-dial-sec]");
    if (secEl) {
      const nextSec = String(reading.remainingSeconds);
      if (secEl.textContent !== nextSec) secEl.textContent = nextSec;
    }

    const housing = card.querySelector<HTMLElement>("[data-dial-housing]");
    if (housing) {
      housing.classList.toggle("is-warn", isWarn || isUrgent);
      housing.classList.remove("is-urgent");
      const activeTicks = Math.ceil(reading.progress * 30);
      const lines = housing.querySelectorAll<SVGLineElement>("[data-dial-tick]");
      for (let i = 0; i < lines.length; i++) {
        lines[i]?.classList.toggle("is-lit", i < activeTicks);
      }
    }
  }
}
