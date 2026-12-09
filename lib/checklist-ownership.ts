export const MAX_ID_LIST = 500;

/** Parse a client-supplied bigint row id. Null unless a positive safe integer. */
export function parseRowId(raw: unknown): number | null {
  let n: number;
  if (typeof raw === "number") n = raw;
  else if (typeof raw === "string" && /^\d{1,15}$/.test(raw)) n = Number(raw);
  else return null;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** Validate a list of ids from a request body: positive ids, deduplicated, bounded. */
export function normalizeIdList(input: unknown): { ok: true; ids: number[] } | { ok: false } {
  if (!Array.isArray(input) || input.length > MAX_ID_LIST) return { ok: false };
  const ids = new Set<number>();
  for (const item of input) {
    const id = parseRowId(item);
    if (id === null) return { ok: false };
    ids.add(id);
  }
  return { ok: true, ids: [...ids] };
}

/** True when every requested id is in the set of ids owned by the caller's scope. */
export function allIdsOwned(requested: number[], owned: Iterable<number>): boolean {
  const set = new Set(owned);
  return requested.every((id) => set.has(id));
}

export type TreeCheck =
  | { ok: true }
  | { ok: false; reason: "shape" | "foreign_section" | "foreign_item" };

const isNew = (id: unknown) => id === undefined || id === null;

/**
 * Check the section/task tree sent to PUT /api/checklists/[id].
 * Every id that is present must belong to the verified checklist; rows without
 * an id are new. Anything else is rejected before any write happens.
 */
export function validateChecklistTree(
  sections: unknown,
  existingSectionIds: Iterable<number>,
  existingItemIds: Iterable<number>,
): TreeCheck {
  if (!Array.isArray(sections)) return { ok: false, reason: "shape" };
  const ownSections = new Set(existingSectionIds);
  const ownItems = new Set(existingItemIds);

  for (const sec of sections) {
    if (!sec || typeof sec !== "object" || Array.isArray(sec)) return { ok: false, reason: "shape" };
    const s = sec as { id?: unknown; tasks?: unknown };
    if (!isNew(s.id)) {
      const id = parseRowId(s.id);
      if (id === null) return { ok: false, reason: "shape" };
      if (!ownSections.has(id)) return { ok: false, reason: "foreign_section" };
    }
    if (s.tasks !== undefined && s.tasks !== null) {
      if (!Array.isArray(s.tasks)) return { ok: false, reason: "shape" };
      for (const task of s.tasks) {
        if (!task || typeof task !== "object" || Array.isArray(task)) return { ok: false, reason: "shape" };
        const t = task as { id?: unknown };
        if (!isNew(t.id)) {
          const id = parseRowId(t.id);
          if (id === null) return { ok: false, reason: "shape" };
          if (!ownItems.has(id)) return { ok: false, reason: "foreign_item" };
        }
      }
    }
  }
  return { ok: true };
}
