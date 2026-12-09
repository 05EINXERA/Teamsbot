export const MAX_CHECKLIST_IDS = 500;

/** Parse a client-supplied bigint row id. Returns null unless it is a positive safe integer. */
export function parseRowId(raw: unknown): number | null {
  let n: number;
  if (typeof raw === "number") n = raw;
  else if (typeof raw === "string" && /^\d{1,15}$/.test(raw)) n = Number(raw);
  else return null;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** Validate a `checklist_ids` body field: array of positive ids, deduplicated, bounded. */
export function normalizeChecklistIds(
  input: unknown,
): { ok: true; ids: number[] } | { ok: false } {
  if (!Array.isArray(input) || input.length > MAX_CHECKLIST_IDS) return { ok: false };
  const ids = new Set<number>();
  for (const item of input) {
    const id = parseRowId(item);
    if (id === null) return { ok: false };
    ids.add(id);
  }
  return { ok: true, ids: [...ids] };
}

/** True when every requested id is in the set of ids that belong to the caller's workspace. */
export function allIdsOwned(requested: number[], owned: Iterable<number>): boolean {
  const set = new Set(owned);
  return requested.every((id) => set.has(id));
}
