// Kept local (no relative import) so the node test runner can load this file as-is.
// Same rule as parseRowId in lib/checklist-ownership.ts.
function parseRowId(raw: unknown): number | null {
  let n: number;
  if (typeof raw === "number") n = raw;
  else if (typeof raw === "string" && /^\d{1,15}$/.test(raw)) n = Number(raw);
  else return null;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export type Submission = {
  checklistId: number;
  submittedBy: string;
  reason: string | null;
  values: Record<string, string>;
  departmentId: number | null;
  userId: number | null;
};

export type ParseResult = { ok: true; value: Submission } | { ok: false; error: string };

const fail = (error: string): ParseResult => ({ ok: false, error });

/** Shape check for the public submit body. DB-backed ownership checks live in the route. */
export function parseSubmission(body: unknown): ParseResult {
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail("リクエストが不正です");
  const b = body as Record<string, unknown>;

  const checklistId = parseRowId(b.checklist_id);
  if (checklistId === null) return fail("必須項目が不足しています");

  if (typeof b.submitted_by !== "string" || !b.submitted_by.trim()) return fail("必須項目が不足しています");

  if (b.reason !== undefined && b.reason !== null && typeof b.reason !== "string") {
    return fail("リクエストが不正です");
  }

  if (!b.values || typeof b.values !== "object" || Array.isArray(b.values)) {
    return fail("必須項目が不足しています");
  }
  const values: Record<string, string> = {};
  for (const [key, raw] of Object.entries(b.values as Record<string, unknown>)) {
    if (parseRowId(key) === null) return fail("リクエストが不正です");
    if (typeof raw !== "string" && typeof raw !== "boolean" && typeof raw !== "number") {
      return fail("リクエストが不正です");
    }
    values[key] = String(raw);
  }

  let departmentId: number | null = null;
  if (b.department_id !== undefined && b.department_id !== null && b.department_id !== "") {
    departmentId = parseRowId(b.department_id);
    if (departmentId === null) return fail("リクエストが不正です");
  }

  let userId: number | null = null;
  if (b.user_id !== undefined && b.user_id !== null && b.user_id !== "") {
    userId = parseRowId(b.user_id);
    if (userId === null) return fail("リクエストが不正です");
  }

  return {
    ok: true,
    value: {
      checklistId,
      submittedBy: b.submitted_by,
      reason: typeof b.reason === "string" ? b.reason : null,
      values,
      departmentId,
      userId,
    },
  };
}

/** Every submitted item id must be an item of this checklist. */
export function valueKeysBelongToChecklist(keys: string[], itemIds: number[]): boolean {
  const owned = new Set(itemIds.map(String));
  return keys.every((k) => owned.has(k));
}
