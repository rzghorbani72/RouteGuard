/** Share identical in-flight requests and briefly reuse successful responses. */
export function createRequestCache<T>(ttlMs: number, maxEntries: number) {
  const entries = new Map<string, { promise: Promise<T>; expiresAt: number }>();

  return (key: string, load: () => Promise<T>): Promise<T> => {
    const now = Date.now();
    for (const [cachedKey, entry] of entries) {
      if (entry.expiresAt <= now) entries.delete(cachedKey);
    }
    const existing = entries.get(key);
    if (existing) return existing.promise;

    const entry = { promise: Promise.resolve().then(load), expiresAt: Infinity };
    entries.set(key, entry);
    void entry.promise.then(() => {
      entry.expiresAt = Date.now() + ttlMs;
      for (const [cachedKey, cached] of entries) {
        if (entries.size <= maxEntries) break;
        if (cached.expiresAt !== Infinity) entries.delete(cachedKey);
      }
    }, () => {
      if (entries.get(key) === entry) entries.delete(key);
    });
    return entry.promise;
  };
}
