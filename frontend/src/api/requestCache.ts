export type QueryKey = readonly (string | number | boolean | null)[];

export class RateLimitedError extends Error {
  readonly retryDelayMs: number;

  constructor(message: string, retryAfter: string | null = null) {
    super(message);
    const seconds =
      retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : NaN;
    const dateDelay =
      retryAfter && !Number.isFinite(seconds)
        ? Date.parse(retryAfter) - Date.now()
        : NaN;
    this.retryDelayMs = Math.max(
      1000,
      Number.isFinite(seconds)
        ? seconds
        : Number.isFinite(dateDelay)
          ? dateDelay
          : 60_000,
    );
  }
}

type CacheEntry<T> = {
  promise: Promise<T>;
  expiresAt: number;
  controller: AbortController;
  subscribers: number;
  pending: boolean;
};

/** Share identical in-flight queries and briefly reuse successful responses. */
export function createRequestCache<T>(ttlMs: number, maxEntries: number) {
  const entries = new Map<string, CacheEntry<T>>();
  const trim = () => {
    for (const [key, entry] of entries) {
      if (entries.size <= maxEntries) break;
      if (!entry.pending) entries.delete(key);
    }
  };

  return (
    queryKey: QueryKey,
    load: (signal: AbortSignal) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> => {
    if (signal?.aborted) return Promise.reject(signal.reason);
    const key = JSON.stringify(queryKey);
    const now = Date.now();
    for (const [cachedKey, entry] of entries) {
      if (entry.expiresAt <= now) entries.delete(cachedKey);
    }
    let entry = entries.get(key);
    if (!entry) {
      const controller = new AbortController();
      const created: CacheEntry<T> = {
        promise: Promise.resolve().then(() => load(controller.signal)),
        expiresAt: Infinity,
        controller,
        subscribers: 0,
        pending: true,
      };
      entries.set(key, created);
      void created.promise.then(
        () => {
          created.pending = false;
          created.expiresAt = Date.now() + ttlMs;
          trim();
        },
        (error: unknown) => {
          created.pending = false;
          if (entries.get(key) !== created) return;
          if (error instanceof RateLimitedError) {
            created.expiresAt = Date.now() + error.retryDelayMs;
            trim();
          } else {
            entries.delete(key);
          }
        },
      );
      entry = created;
    }
    const shared = entry;
    shared.subscribers++;
    if (!signal)
      return shared.promise.finally(() => {
        shared.subscribers--;
      });

    return new Promise<T>((resolve, reject) => {
      const finish = () => {
        signal.removeEventListener("abort", cancel);
        shared.subscribers--;
      };
      const cancel = () => {
        finish();
        if (shared.pending && shared.subscribers === 0) {
          if (entries.get(key) === shared) entries.delete(key);
          shared.controller.abort();
        }
        reject(signal.reason);
      };
      signal.addEventListener("abort", cancel, { once: true });
      void shared.promise.then(
        (value) => {
          if (!signal.aborted) {
            finish();
            resolve(value);
          }
        },
        (error: unknown) => {
          if (!signal.aborted) {
            finish();
            reject(error);
          }
        },
      );
    });
  };
}
