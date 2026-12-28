import { generateCurrentAndNext } from "./totp";
import type { TotpComputation, TotpToken } from "./types";

/**
 * Epoch-cached TOTP computation manager to avoid redundant Web Crypto calls
 * while updating sub-second progress smoothly at 60fps.
 */
export class TotpReadingCache {
  readonly readings = new Map<string, TotpComputation>();
  readonly lastCounters = new Map<string, bigint>();
  private epochKeys = new Map<string, string>();
  private computing = false;

  async computeAll(tokens: TotpToken[], nowMs: number, force = false): Promise<void> {
    await Promise.all(
      tokens.map(async (token) => {
        const period = Math.max(1, Math.floor(token.period || 30));
        const periodMs = period * 1000;
        const epochIndex = Math.floor(nowMs / periodMs);
        const cacheKey = `${epochIndex}:${token.secret}:${token.algorithm}:${token.digits}:${period}`;
        const existing = this.readings.get(token.id);
        const elapsedMs = nowMs - epochIndex * periodMs;
        const remainingMs = Math.max(0, periodMs - elapsedMs);

        if (!force && existing && this.epochKeys.get(token.id) === cacheKey) {
          existing.remainingMs = remainingMs;
          existing.remainingSeconds = Math.ceil(remainingMs / 1000);
          existing.progress = remainingMs / periodMs;
          return;
        }

        try {
          const computed = await generateCurrentAndNext(token, nowMs);
          this.readings.set(token.id, computed);
          this.epochKeys.set(token.id, cacheKey);
        } catch {
          // Ignore malformed secret gracefully
        }
      }),
    );
  }

  async getOrCompute(token: TotpToken, nowMs = Date.now()): Promise<TotpComputation> {
    const cached = this.readings.get(token.id);
    if (cached) return cached;
    const computed = await generateCurrentAndNext(token, nowMs);
    this.readings.set(token.id, computed);
    return computed;
  }

  startLoop(onFrame: (nowMs: number) => { tokens: TotpToken[]; afterCompute: () => void } | null): void {
    const step = () => {
      const nowMs = Date.now();
      const job = onFrame(nowMs);
      if (job && job.tokens.length > 0 && !this.computing) {
        this.computing = true;
        void this.computeAll(job.tokens, nowMs).then(() => {
          job.afterCompute();
          this.computing = false;
        });
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}
