export type ClaimError = {
  code?: string;
  message: string;
};

/**
 * True only for PostgreSQL unique-constraint violation (`23505`).
 */
export function isUniqueViolation(err: { code?: string } | null | undefined): boolean {
  return err?.code === "23505";
}

/**
 * Claim today's `reminder_runs` slot before running workspace checks.
 * - `23505` unique violation means today's slot is already claimed -> skip without releasing.
 * - Any other claim error throws instead of falsely reporting already-processed.
 * - If `work()` throws, release the claim so a subsequent run can retry, then rethrow.
 */
export async function runWithDailyClaim(
  claim: () => Promise<{ error: ClaimError | null }>,
  release: () => Promise<{ error: { message: string } | null } | void>,
  work: () => Promise<string>,
  log: (msg: string, err?: unknown) => void = console.error,
): Promise<string> {
  const { error: claimErr } = await claim();
  if (claimErr) {
    if (isUniqueViolation(claimErr)) {
      return "already_processed_today";
    }
    throw new Error(claimErr.message);
  }

  try {
    return await work();
  } catch (err) {
    try {
      const res = await release();
      if (res && res.error) {
        log("[daily-check] failed to release reminder_runs claim:", res.error.message);
      }
    } catch (releaseErr) {
      log("[daily-check] failed to release reminder_runs claim:", releaseErr);
    }
    throw err;
  }
}

/**
 * Process each workspace independently so a failure in one workspace never
 * aborts daily reminder checks for the remaining workspaces.
 */
export async function runWorkspacesIsolated<T extends { id: string; name: string }>(
  workspaces: T[],
  processFn: (ws: T) => Promise<string>,
  log: (msg: string, err?: unknown) => void = console.error,
): Promise<Record<string, string>> {
  const results: Record<string, string> = {};
  for (const ws of workspaces) {
    try {
      results[ws.name] = await processFn(ws);
    } catch (err) {
      log(`[daily-check] workspace ${ws.id} failed:`, err);
      results[ws.name] = "error";
    }
  }
  return results;
}
