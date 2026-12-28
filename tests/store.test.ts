import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TaktStore } from "../src/state/store";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe("TaktStore concurrency safety", () => {
  beforeEach(() => {
    const storage = createMemoryStorage();
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("window", {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      matchMedia: () => ({ matches: false }),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("advances sync version across back-to-back edits without self-inflicting 409", async () => {
    let serverVersion = 0;
    const seenExpectedVersions: number[] = [];
    let releaseFirstPut: () => void = () => {};
    let firstPutStarted: () => void = () => {};
    const firstPutArrived = new Promise<void>((resolve) => {
      firstPutStarted = resolve;
    });

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/health") {
        return new Response(
          JSON.stringify({
            status: "ok",
            app: "takt",
            storage: "file",
            hasVault: serverVersion > 0,
            version: serverVersion,
          }),
          { status: 200 },
        );
      }
      if (url === "/api/vault" && init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as {
          expectedVersion: number;
          envelope: Record<string, unknown>;
        };
        seenExpectedVersions.push(body.expectedVersion);

        if (seenExpectedVersions.length === 1) {
          firstPutStarted?.();
          await new Promise<void>((resolve) => {
            releaseFirstPut = resolve;
          });
        }

        if (body.expectedVersion !== serverVersion) {
          return new Response(
            JSON.stringify({
              error: "version conflict",
              latest: { version: serverVersion, updatedAt: new Date().toISOString(), envelope: body.envelope },
            }),
            { status: 409 },
          );
        }
        serverVersion += 1;
        return new Response(
          JSON.stringify({ version: serverVersion, updatedAt: new Date().toISOString() }),
          { status: 200 },
        );
      }
      return new Response("not found", { status: 404 });
    });
    vi.stubGlobal("fetch", mockFetch);

    const store = new TaktStore();
    await store.initSync();
    await store.enableEncryption("test-master-pass");

    // Start first PUT (v0 -> v1) and pause it mid-flight
    const firstSync = store.enableSync("test-sync-token-123456");
    await firstPutArrived;

    // Perform a second edit while PUT #1 is still in flight (queues PUT #2)
    await store.addTokens([
      {
        issuer: "GitHub",
        account: "alice@example.com",
        secret: "JBSWY3DPEHPK3PXP",
        algorithm: "SHA-1",
        digits: 6,
        period: 30,
        tag: "Dev",
      },
    ]);

    // Release PUT #1 and wait for queued PUT #2 to finish
    releaseFirstPut?.();
    await firstSync;
    await store.syncNow(true);

    expect(seenExpectedVersions).toEqual([0, 1]);
    expect(serverVersion).toBe(2);
    expect(store.getState().sync.status).toBe("synced");
    expect(store.getState().sync.version).toBe(2);
  });

  it("prevents in-flight encrypted mutations and password changes from leaking state after lockVault()", async () => {
    const store = new TaktStore();
    await store.enableEncryption("test-master-pass");
    await store.addTokens([
      {
        issuer: "Cloudflare",
        account: "ops@example.com",
        secret: "JBSWY3DPEHPK3PXP",
        algorithm: "SHA-1",
        digits: 6,
        period: 30,
        tag: "Cloud",
      },
    ]);

    // Kick off an async password change (awaits 600k PBKDF2), let it enter decryptVault, then lock mid-flight
    const changePromise = store.changeMasterPassword("test-master-pass", "new-master-pass");
    await Promise.resolve();
    const addPromise = store.addTokens([
      {
        issuer: "GitLab",
        account: "dev@example.com",
        secret: "MFRGGZDFMZTWQ2LK",
        algorithm: "SHA-1",
        digits: 6,
        period: 30,
        tag: "Dev",
      },
    ]);
    store.lockVault();

    await Promise.all([changePromise, addPromise]);

    expect(store.getState().locked).toBe(true);
    expect(store.getState().tokens).toHaveLength(0);

    // Original password must still unlock cleanly (aborted password change must not have clobbered it)
    await store.unlockVault("test-master-pass");
    expect(store.getState().locked).toBe(false);
    expect(store.getState().tokens).toHaveLength(1);
    expect(store.getState().tokens[0]?.issuer).toBe("Cloudflare");
  });
});
