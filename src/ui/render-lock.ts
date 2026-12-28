import type { Locale } from "../core/types";
import { t } from "../i18n";
import { icons } from "./icons";

export function renderLockScreen(iterations: number, loc: Locale): string {
  return `
    <main class="lock-stage" role="main">
      <section class="lock-chassis" aria-labelledby="lock-title">
        <div class="lock-header">
          <div class="lock-status-line">
            <span class="led-dot is-warn" aria-hidden="true"></span>
            <span>${t(loc, "lockEyebrow")}</span>
          </div>
          <h1 id="lock-title" class="lock-title">${t(loc, "lockTitle")}</h1>
          <p class="lock-sub">${t(loc, "lockSub", { iter: iterations.toLocaleString() })}</p>
        </div>

        <form class="lock-form" data-form="unlock-vault">
          <label class="field-group">
            <span class="field-label">${t(loc, "lockPwLabel")}</span>
            <div class="password-wrap">
              <input
                type="password"
                name="password"
                class="hw-input"
                placeholder="${t(loc, "lockPwPlaceholder")}"
                autocomplete="current-password"
                required
                autofocus
              />
              <button
                type="button"
                class="icon-btn"
                data-action="toggle-pw-visibility"
                aria-label="${t(loc, "toggleUri")}"
              >${icons.eye(15)}</button>
            </div>
          </label>

          <p class="form-error" data-lock-error role="alert" hidden></p>

          <button type="submit" class="hw-btn is-primary is-wide" data-lock-submit>
            ${icons.unlock(15)}
            <span>${t(loc, "lockSubmit")}</span>
          </button>
        </form>

        <div class="lock-footer">
          <button type="button" class="text-danger-btn" data-action="reset-locked-vault">
            ${t(loc, "lockResetLink")}
          </button>
        </div>
      </section>
    </main>
  `;
}
