/**
 * Memoise an async factory, but forget the result if it rejects so the next
 * call retries instead of replaying a cached failure for the life of a warm
 * serverless instance.
 */
export function memoizeUntilFailure<T>(factory: () => Promise<T>): () => Promise<T> {
  let cached: Promise<T> | null = null;
  return () => {
    if (!cached) {
      const p = factory();
      cached = p;
      p.catch(() => {
        if (cached === p) cached = null;
      });
    }
    return cached;
  };
}
