export type PageResult<T> = {
  data: T[] | null;
  error: { message: string } | null;
};

export const DEFAULT_PAGE_SIZE = 1000;

/**
 * Fetch every row from a Supabase/PostgREST query using `.range(from, to)`.
 * Callers must include a deterministic `.order(...)` with a unique tie-breaker
 * (e.g. `id`) so rows cannot shift across 1000-row page boundaries.
 */
export async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => Promise<PageResult<T>>,
  pageSize = DEFAULT_PAGE_SIZE,
): Promise<T[]> {
  if (!Number.isInteger(pageSize) || pageSize <= 0) {
    throw new Error(`Invalid pageSize: ${pageSize}`);
  }

  const all: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const to = from + pageSize - 1;
    const { data, error } = await fetchPage(from, to);
    if (error) throw new Error(error.message);

    const rows = data ?? [];
    all.push(...rows);
    if (rows.length < pageSize) break;
  }
  return all;
}
