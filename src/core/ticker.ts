import { generateCurrentAndNext } from "./totp";
import type { TotpComputation, TotpToken } from "./types";

function fnv1a32(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

/**
 * Epoch-cached TOTP computation manager to avoid redundant Web Crypto calls
 * while updating sub-second progress smoothly at 60fps.
 */
export class TotpReadingCache {
  readonly readings = new Map<string, TotpComputation>();
  readonly lastCounters = new Map<string, bigint>();
  private epochKeys = new Map<string, string>();
  private computing = false;

  clear(): void {
    this.readings.clear();
    this.lastCounters.clear();
    this.epochKeys.clear();
  }

  async computeAll(tokens: TotpToken[], nowMs: number, force = false): Promise<void> {
    const activeIds = new Set(tokens.map((t) => t.id));
    for (const id of this.readings.keys()) {
      if (!activeIds.has(id)) {
        this.readings.delete(id);
        this.lastCounters.delete(id);
        this.epochKeys.delete(id);
      }
    }

    await Promise.all(
      tokens.map(async (token) => {
        const period = Math.max(1, Math.floor(token.period || 30));
        const periodMs = period * 1000;
        const epochIndex = Math.floor(nowMs / periodMs);
        const secretTag = fnv1a32(token.secret);
        const cacheKey = `${epochIndex}:${secretTag}:${token.algorithm}:${token.digits}:${period}`;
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

  startLoop(
    onFrame: (nowMs: number) => { tokens: TotpToken[]; afterCompute: () => void } | null,
  ): void {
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
