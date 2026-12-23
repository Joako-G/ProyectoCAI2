/**
 * A driver error carries the failing row in its detail, and unhandled errors are logged. The camp rows hold personal
 * and health data of minors, so only the code and the constraint travel on.
 */
export async function withoutRowData<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const { code, constraint } = error as { code?: unknown; constraint?: unknown };
    // Errors of the application itself (conflict, not found) have no SQLSTATE and pass through.
    if (typeof code !== 'string') throw error;
    throw new Error(`Camp database error ${code}${typeof constraint === 'string' ? ` on ${constraint}` : ''}`);
  }
}
